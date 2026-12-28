import { useSignal } from '@preact/signals'
import type { TargetedSubmitEvent } from 'preact'
import { useTranslation } from 'react-i18next'
import { api, Tap } from '../lib/api'
import { gitCouldNotSignIn, tapNameFor } from '../lib/tapAddress'
import { useTapTrust } from '../lib/tapTrust'
import { useJobs } from '../context/JobsContext'
import { useConfirm } from '../context/ConfirmContext'
import { bump, useRefreshEffect } from '../context/RefreshSignal'
import { loadTaps, tapsSignal, untrustedTaps } from '../context/TapsSignal'
import { ChevronDownIcon, ExternalLinkIcon, TapIcon, TrashIcon } from '../components/Icons'
import ExternalLink from '../components/ExternalLink'
import LoadingRow from '../components/LoadingRow'
import ErrorAlert from '../components/ErrorAlert'
import PageTitle from '../components/PageTitle'

function TrustBadge({ trust }: { trust: string }) {
  const { t } = useTranslation()
  if (trust === 'official') return <span className="badge badge-sm badge-ghost">{t('taps.badgeOfficial')}</span>
  if (trust === 'trusted') {
    return <span className="badge badge-sm badge-success badge-outline">{t('taps.badgeTrusted')}</span>
  }
  if (trust === 'untrusted') {
    return <span className="badge badge-sm badge-warning badge-outline">{t('taps.badgeUntrusted')}</span>
  }
  return null
}

export default function Taps() {
  const { t } = useTranslation()
  const { runAction } = useJobs()
  const confirm = useConfirm()
  const { trust, untrust } = useTapTrust()
  const { taps, loading, error } = tapsSignal.value
  const newTap = useSignal('')
  const adding = useSignal(false)
  const withAddress = useSignal(false)
  const address = useSignal('')
  const addError = useSignal<string | null>(null)
  const rowBusy = useSignal<string | null>(null)
  const expanded = useSignal<string | null>(null)
  const removeError = useSignal<Record<string, string>>({})

  useRefreshEffect(() => void loadTaps())

  async function addTap(e: TargetedSubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    const name = newTap.value.trim()
    const url = withAddress.value ? address.value.trim() : ''
    if (!name || adding.value) return
    addError.value = null
    adding.value = true
    try {
      await (url ? addFrom(name, url) : add(() => api.tapAdd(name)))
    } finally {
      adding.value = false
    }
  }

  async function addFrom(name: string, url: string) {
    const problem = await api.checkTapUrl(url)
    if (problem) {
      addError.value = t(problem === 'password' ? 'taps.addressPassword' : 'taps.addressInvalid')
      return
    }
    const existing = tapsSignal.peek().taps.find((tap) => tap.name === tapNameFor(name))
    const change = !!existing && existing.remote !== url
    if (change) {
      const { ok } = await confirm({
        title: t('taps.confirmAddressTitle', { name: existing.name }),
        body: t('taps.confirmAddressBody', { from: existing.remote, to: url }),
        confirmLabel: t('taps.confirmAddressLabel'),
      })
      if (!ok) return
    }
    const output = await add(() => api.tapAddFrom(name, url, change), change ? existing.name : undefined)
    if (output && gitCouldNotSignIn(output)) addError.value = t('taps.addressSignIn')
  }

  /** Adds a tap and offers to trust it. Resolves to what brew printed if that failed. */
  async function add(action: () => Promise<string>, changed?: string): Promise<string | void> {
    const before = new Set(tapsSignal.peek().taps.map((tap) => tap.name))
    const job = await runAction(action)
    await loadTaps()
    if (job.status !== 'success') return job.lines.map((l) => l.text).join('\n')
    newTap.value = ''
    address.value = ''
    withAddress.value = false
    bump()
    // Found by comparing lists, since Homebrew tidies the name that was typed
    // ("HashiCorp/homebrew-tap" becomes "hashicorp/tap").
    const added = untrustedTaps.peek().find((n) => n === changed || !before.has(n))
    if (added) await trust(added)
  }

  async function changeTrust(tap: Tap) {
    rowBusy.value = tap.name
    await (tap.trust === 'untrusted' ? trust(tap.name) : untrust(tap.name))
    rowBusy.value = null
  }

  async function removeTap(name: string) {
    const { ok } = await confirm({
      title: t('taps.confirmRemoveTitle', { name }),
      danger: true,
      confirmLabel: t('taps.confirmRemoveLabel'),
    })
    if (!ok) return
    rowBusy.value = name
    removeError.value = { ...removeError.value, [name]: '' }
    const job = await runAction(() => api.tapRemove(name))
    rowBusy.value = null
    if (job.status === 'error') {
      removeError.value = { ...removeError.value, [name]: job.error || t('taps.removeFailedFallback') }
      return
    }
    bump()
  }

  async function forceRemoveTap(name: string) {
    const { ok } = await confirm({
      title: t('taps.confirmForceRemoveTitle', { name }),
      body: t('taps.confirmForceRemoveBody'),
      danger: true,
      confirmLabel: t('taps.confirmForceRemoveLabel'),
    })
    if (!ok) return
    rowBusy.value = name
    await runAction(() => api.tapRemoveForce(name))
    rowBusy.value = null
    removeError.value = { ...removeError.value, [name]: '' }
    bump()
  }

  return (
    <div className="p-6">
      <PageTitle>{t('taps.title')}</PageTitle>
      <p className="text-base-content/60 text-sm mb-4">{t('taps.subtitle')}</p>

      <form onSubmit={addTap} className="mb-6 space-y-2">
        <div className="flex gap-2">
          <label className="input input-sm flex-1">
            <TapIcon className="size-4 opacity-50" />
            <input
              data-guide="taps-add-input"
              type="text"
              aria-label={t('taps.addPlaceholder')}
              placeholder={t('taps.addPlaceholder')}
              value={newTap.value}
              onInput={(e) => (newTap.value = e.currentTarget.value)}
            />
          </label>
          <button
            data-guide="taps-add-button"
            className="btn btn-sm btn-primary"
            type="submit"
            disabled={adding.value || !newTap.value.trim() || (withAddress.value && !address.value.trim())}
          >
            {adding.value ? <span className="loading loading-spinner loading-xs" /> : t('taps.addButton')}
          </button>
        </div>
        <label className="label cursor-pointer gap-2 text-sm">
          <input
            data-guide="taps-address"
            type="checkbox"
            className="checkbox checkbox-sm"
            checked={withAddress.value}
            onChange={(e) => {
              withAddress.value = e.currentTarget.checked
              addError.value = null
            }}
          />
          {t('taps.addressToggle')}
        </label>
        {withAddress.value && (
          <input
            type="text"
            className="input input-sm w-full font-mono"
            aria-label={t('taps.addressLabel')}
            placeholder="https://gitlab.com/team/homebrew-tap.git"
            spellcheck={false}
            autocapitalize="off"
            autocomplete="off"
            value={address.value}
            onInput={(e) => {
              address.value = e.currentTarget.value
              addError.value = null
            }}
          />
        )}
        {withAddress.value && /^\s*http:\/\//i.test(address.value) && (
          <p role="status" className="alert alert-warning alert-soft text-sm">
            {t('taps.addressHttp')}
          </p>
        )}
        {addError.value && (
          <p role="alert" className="alert alert-error alert-soft text-sm">
            {addError.value}
          </p>
        )}
      </form>

      {loading && taps.length === 0 ? (
        <LoadingRow>{t('common.loading')}</LoadingRow>
      ) : error ? (
        <ErrorAlert title={t('taps.errorTitle')} message={error} onRetry={() => void loadTaps()} />
      ) : (
        <ul className="menu bg-base-200 rounded-box w-full border border-base-300 shadow-card p-0 divide-y divide-base-300 [&_li]:rounded-none">
          {taps.map((tap) => (
            <li key={tap.name}>
              <div className="flex flex-col items-stretch p-0!">
                <div className="flex items-center gap-2 px-3 py-2">
                  <button
                    type="button"
                    className="flex items-center gap-1.5 font-mono text-sm min-w-0"
                    aria-expanded={expanded.value === tap.name}
                    onClick={() => (expanded.value = expanded.value === tap.name ? null : tap.name)}
                  >
                    <ChevronDownIcon
                      className={`size-3.5 shrink-0 transition-transform ${expanded.value === tap.name ? '' : '-rotate-90'}`}
                    />
                    <span className="wrap-anywhere text-left">{tap.name}</span>
                  </button>
                  <TrustBadge trust={tap.trust} />
                  <span className="flex-1" />
                  {(tap.trust === 'trusted' || tap.trust === 'untrusted') && (
                    <button
                      data-guide="taps-trust"
                      type="button"
                      className={`btn btn-xs ${tap.trust === 'untrusted' ? 'btn-primary' : 'btn-ghost'}`}
                      disabled={rowBusy.value === tap.name}
                      onClick={() => void changeTrust(tap)}
                    >
                      {tap.trust === 'untrusted' ? t('taps.trustButton') : t('taps.untrustButton')}
                    </button>
                  )}
                  <button
                    data-guide="taps-untap"
                    type="button"
                    className="btn btn-xs btn-ghost text-error"
                    disabled={rowBusy.value === tap.name}
                    onClick={() => void removeTap(tap.name)}
                    title={t('taps.untapTooltip')}
                  >
                    <TrashIcon className="size-4" />
                  </button>
                </div>
                {expanded.value === tap.name && (
                  <div className="px-3 pb-3 text-xs text-base-content/60 space-y-0.5">
                    {/^https?:/.test(tap.remote) ? (
                      <ExternalLink className="link inline-flex items-center gap-1 break-all" href={tap.remote}>
                        {tap.remote} <ExternalLinkIcon className="size-3 shrink-0" />
                      </ExternalLink>
                    ) : (
                      tap.remote && <div className="break-all">{tap.remote}</div>
                    )}
                    <div>
                      {t('taps.formulaCaskCounts', { formulaCount: tap.formulaCount, caskCount: tap.caskCount })}
                    </div>
                    {tap.lastCommit && <div>{t('taps.lastCommit', { commit: tap.lastCommit })}</div>}
                  </div>
                )}
                {removeError.value[tap.name] && (
                  <div className="px-3 pb-3">
                    <div
                      role="status"
                      className="alert alert-warning alert-soft text-xs flex items-center justify-between gap-2"
                    >
                      <span>{removeError.value[tap.name]}</span>
                      <button type="button" className="btn btn-xs" onClick={() => void forceRemoveTap(tap.name)}>
                        {t('taps.forceUntap')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </li>
          ))}
          {taps.length === 0 && <li className="text-base-content/50 text-sm px-3 py-2">{t('taps.noTaps')}</li>}
        </ul>
      )}
    </div>
  )
}
