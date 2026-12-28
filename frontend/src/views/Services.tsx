import { Fragment } from 'preact'
import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { Trans, useTranslation } from 'react-i18next'
import { api } from '../lib/api'
import { useJobs } from '../context/JobsContext'
import { useConfirm } from '../context/ConfirmContext'
import { servicesSignal, ensureServicesLoaded, loadServices } from '../context/ServicesSignal'
import { bump, refreshSignal } from '../context/RefreshSignal'
import ServiceDetails from '../components/ServiceDetails'
import AskMeadowButton from '../components/AskMeadowButton'
import { ChevronDownIcon, PlayIcon, RefreshIcon, SquareIcon } from '../components/Icons'
import TableShell from '../components/TableShell'
import LoadingRow from '../components/LoadingRow'
import EmptyState from '../components/EmptyState'
import ErrorAlert from '../components/ErrorAlert'
import PageTitle from '../components/PageTitle'

function statusBadge(status: string) {
  const s = status.toLowerCase()
  if (s === 'started') return 'badge-success badge-soft'
  if (s === 'error') return 'badge-error badge-soft'
  if (s === 'stopped' || s === 'none') return 'badge-ghost'
  return 'badge-info badge-soft'
}

export default function Services() {
  const { t } = useTranslation()
  const { runAction } = useJobs()
  const confirm = useConfirm()
  const { services, loading, error } = servicesSignal.value
  const rowBusy = useSignal<string | null>(null)
  const cleaningUp = useSignal(false)
  const open = useSignal<{ name: string; errors: boolean } | null>(null)

  // ensureServicesLoaded() is idempotent: if Sidebar's onMouseEnter already
  // kicked off a fetch before this view even mounted, this is a no-op and
  // the data that comes back is whatever that fetch returns. loadServices()
  // is the separate, always-real-fetch path for a bump() after the initial
  // mount, since that means something else in the app changed and this
  // view genuinely needs fresh data, not whatever's cached.
  const mountedAtRefresh = useSignal(refreshSignal.peek())
  useSignalEffect(() => {
    const token = refreshSignal.value
    untracked(() => (token === mountedAtRefresh.peek() ? ensureServicesLoaded() : loadServices()))
  })

  async function act(name: string, action: () => Promise<string>) {
    rowBusy.value = name
    await runAction(action)
    rowBusy.value = null
    loadServices()
    bump()
  }

  async function kill(name: string) {
    const { ok } = await confirm({
      title: t('services.killConfirmTitle', { name }),
      body: t('services.killConfirmBody'),
      confirmLabel: t('services.killConfirmLabel'),
      danger: true,
    })
    if (ok) await act(name, () => api.serviceKill(name))
  }

  function toggle(name: string, errors = false) {
    const now = open.peek()
    open.value = now?.name === name && now.errors === errors ? null : { name, errors }
  }

  async function cleanup() {
    cleaningUp.value = true
    await runAction(() => api.servicesCleanup())
    cleaningUp.value = false
    loadServices()
  }

  return (
    <div className="p-6">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 mb-4">
        <div>
          <PageTitle>{t('services.title')}</PageTitle>
          <p className="text-base-content/60 text-sm">
            <Trans i18nKey="services.subtitle" components={{ path: <span className="font-mono" /> } as any} />
          </p>
        </div>
        <div className="flex gap-2">
          <button
            data-guide="services-cleanup"
            type="button"
            className="btn btn-sm"
            disabled={cleaningUp.value}
            onClick={cleanup}
          >
            {cleaningUp.value && <span className="loading loading-spinner loading-xs" />} {t('services.cleanUpUnused')}
          </button>
          <button
            data-guide="services-refresh"
            type="button"
            className="btn btn-sm"
            disabled={loading}
            onClick={loadServices}
          >
            <RefreshIcon className="size-4" /> {t('common.refresh')}
          </button>
        </div>
      </div>

      {error ? (
        <ErrorAlert title={t('services.errorTitle')} message={error} onRetry={loadServices} />
      ) : loading && services.length === 0 ? (
        <LoadingRow>{t('common.loading')}</LoadingRow>
      ) : services.length === 0 ? (
        <EmptyState>{t('services.noServices')}</EmptyState>
      ) : (
        <div className="@container">
          <TableShell
            colgroup={[
              <col />,
              <col className="w-28 @2xl:w-32" />,
              <col className="hidden @2xl:table-column w-32" />,
              <col className="hidden @xl:table-column w-20" />,
              <col className="w-24" />,
            ]}
          >
            <thead>
              <tr>
                <th>{t('services.colName')}</th>
                <th>{t('services.colStatus')}</th>
                <th className="hidden @2xl:table-cell">{t('services.colUser')}</th>
                <th className="hidden @xl:table-cell">{t('services.colPid')}</th>
                <th className="text-right">{t('services.colActions')}</th>
              </tr>
            </thead>
            <tbody>
              {services.map((s) => (
                <Fragment key={s.name}>
                  <tr className={open.value?.name === s.name ? 'bg-surface-hi' : ''}>
                    <td className="font-semibold">
                      <button
                        type="button"
                        className="flex items-center gap-1.5 max-w-full cursor-pointer"
                        aria-expanded={open.value?.name === s.name}
                        onClick={() => toggle(s.name, open.peek()?.name === s.name && open.peek()?.errors)}
                      >
                        <ChevronDownIcon
                          className={`size-3.5 shrink-0 transition-transform ${open.value?.name === s.name ? '' : '-rotate-90'}`}
                        />
                        <span className="wrap-anywhere min-w-0 text-left" title={s.name}>
                          {s.name}
                        </span>
                      </button>
                    </td>
                    <td>
                      <span className={`badge badge-sm ${statusBadge(s.status)}`}>{s.status}</span>
                      {!s.running && !!s.exitCode && (
                        <AskMeadowButton
                          item={{
                            label: t('assistant.attachService', { name: s.name }),
                            detail: `service ${s.name}: status ${s.status}, last exit code ${s.exitCode}`,
                          }}
                          question={t('assistant.askService', { name: s.name })}
                          className="mt-1"
                        />
                      )}
                      {!s.running && !!s.exitCode && (
                        <button
                          type="button"
                          className="link link-error block text-xs mt-1"
                          onClick={() => (open.value = { name: s.name, errors: true })}
                        >
                          {t('services.exited', { code: s.exitCode })}
                        </button>
                      )}
                    </td>
                    <td className="hidden @2xl:table-cell text-xs text-base-content/60 truncate" title={s.user}>
                      {s.user}
                    </td>
                    <td className="hidden @xl:table-cell font-mono text-xs truncate">{s.pid || '-'}</td>
                    <td>
                      <div className="flex justify-end gap-1">
                        {s.running ? (
                          <button
                            data-guide="services-stop"
                            type="button"
                            className="btn btn-xs btn-ghost"
                            disabled={rowBusy.value === s.name}
                            onClick={() => act(s.name, () => api.serviceStop(s.name))}
                            title={t('services.stopTooltip')}
                          >
                            <SquareIcon className="size-4" />
                          </button>
                        ) : (
                          <button
                            data-guide="services-start"
                            type="button"
                            className="btn btn-xs btn-ghost text-success"
                            disabled={rowBusy.value === s.name}
                            onClick={() => (open.value = { name: s.name, errors: false })}
                            title={t('services.startTooltip')}
                          >
                            <PlayIcon className="size-4" />
                          </button>
                        )}
                        <button
                          data-guide="services-restart"
                          type="button"
                          className="btn btn-xs btn-ghost"
                          disabled={rowBusy.value === s.name}
                          onClick={() => act(s.name, () => api.serviceRestart(s.name))}
                          title={t('services.restartTooltip')}
                        >
                          <RefreshIcon className="size-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                  {open.value?.name === s.name && (
                    <tr>
                      <td colSpan={5} className="bg-surface-hi border-t border-base-300 px-4">
                        <ServiceDetails
                          key={`${s.name} ${s.pid} ${open.value.errors}`}
                          service={s}
                          showErrors={open.value.errors}
                          busy={rowBusy.value === s.name}
                          onRun={() => act(s.name, () => api.serviceRun(s.name))}
                          onStart={() => act(s.name, () => api.serviceStart(s.name))}
                          onKill={() => kill(s.name)}
                          onRestart={() => act(s.name, () => api.serviceRestart(s.name))}
                        />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </TableShell>
        </div>
      )}
    </div>
  )
}
