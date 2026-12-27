import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { useSignalRef } from '@preact/signals/utils'
import type { ComponentChildren } from 'preact'
import { useTranslation } from 'react-i18next'
import { api, type Service, type ServiceLog } from '../lib/api'
import { useCapabilities } from '../context/CapabilitiesSignal'
import ErrorAlert from './ErrorAlert'
import ServiceEnvEditor from './ServiceEnvEditor'
import { RefreshIcon } from './Icons'
import LoadingRow from './LoadingRow'

interface Props {
  service: Service
  /** Open on the error log, where that's a separate file. */
  showErrors: boolean
  busy: boolean
  onRun: () => void
  onStart: () => void
  onKill: () => void
  onRestart: () => void
}

function Detail({ label, children }: { label: string; children: ComponentChildren }) {
  return (
    <>
      <dt className="text-base-content/60">{label}</dt>
      <dd className="font-mono break-all">{children || '-'}</dd>
    </>
  )
}

/**
 * A service's details and the end of its log. Key it on the service's name
 * and PID, so that the log is read again after a start or stop.
 */
export default function ServiceDetails({ service, showErrors, busy, onRun, onStart, onKill, onRestart }: Props) {
  const { t } = useTranslation()
  const capabilities = useCapabilities()
  const hasFile = !!(service.logPath || service.errorLogPath)
  const hasLog = hasFile || !!service.journalUnit
  const twoLogs = !!service.logPath && !!service.errorLogPath && service.logPath !== service.errorLogPath

  const errors = useSignal(twoLogs && showErrors)
  const log = useSignal<ServiceLog | null>(null)
  const error = useSignal<string | null>(null)
  const reads = useSignal(0)
  const logEl = useSignalRef<HTMLPreElement | null>(null)

  useSignalEffect(() => {
    void reads.value
    const errorLog = errors.value
    if (!hasLog) return
    let current = true
    untracked(() => {
      error.value = null
      api
        .serviceLog(service.name, errorLog)
        .then((v) => current && (log.value = v))
        .catch((e) => current && (error.value = String(e)))
    })
    return () => (current = false)
  })

  // The latest lines are at the bottom.
  useSignalEffect(() => {
    void log.value
    if (logEl.value) logEl.value.scrollTop = logEl.value.scrollHeight
  })

  function show(errorLog: boolean) {
    if (errors.value === errorLog) return
    log.value = null
    errors.value = errorLog
  }

  return (
    <div className="space-y-3 py-2 text-xs whitespace-normal">
      {!service.running && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-xs btn-primary" disabled={busy} onClick={onStart}>
            {t('services.startAtLogin')}
          </button>
          <button type="button" className="btn btn-xs" disabled={busy} onClick={onRun}>
            {t('services.runOnce')}
          </button>
        </div>
      )}
      {service.running && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-xs btn-error" disabled={busy} onClick={onKill}>
            {t('services.kill')}
          </button>
        </div>
      )}
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
        <Detail label={t('services.colStatus')}>{service.status}</Detail>
        <Detail label={t('services.colPid')}>{service.pid}</Detail>
        <Detail label={t('services.exitCode')}>{service.exitCode?.toString()}</Detail>
        <Detail label={t('services.atLogin')}>{service.registered ? t('services.yes') : t('services.no')}</Detail>
        <Detail label={t('services.command')}>{service.command}</Detail>
        <Detail label={t('services.workingDir')}>{service.workingDir}</Detail>
        {service.file && (
          <Detail label={t('services.serviceFile')}>
            <span>{service.file}</span>{' '}
            <button
              type="button"
              className="btn btn-xs btn-ghost font-sans"
              onClick={() => api.revealServiceFile(service.name).catch((e) => (error.value = String(e)))}
            >
              {capabilities.hasFinder ? t('packageDetail.revealInFinder') : t('common.openFolder')}
            </button>
          </Detail>
        )}
        {service.logPath && <Detail label={t('services.log')}>{service.logPath}</Detail>}
        {service.errorLogPath && <Detail label={t('services.errorLog')}>{service.errorLogPath}</Detail>}
      </dl>
      <ServiceEnvEditor name={service.name} running={service.running} user={service.user} onRestart={onRestart} />
      {!hasLog ? (
        <p className="text-base-content/60">{t('services.noLog')}</p>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center gap-1">
            {twoLogs ? (
              [false, true].map((errorLog) => (
                <button
                  type="button"
                  key={String(errorLog)}
                  className={`btn btn-xs ${errors.value === errorLog ? 'btn-active' : 'btn-ghost'}`}
                  aria-pressed={errors.value === errorLog}
                  onClick={() => show(errorLog)}
                >
                  {errorLog ? t('services.errorLog') : t('services.log')}
                </button>
              ))
            ) : (
              <span className="font-semibold">{t('services.log')}</span>
            )}
            <span className="flex-1" />
            <button type="button" className="btn btn-xs btn-ghost" onClick={() => reads.value++}>
              <RefreshIcon className="size-3.5" /> {t('common.refresh')}
            </button>
            {hasFile && (
              <button
                type="button"
                className="btn btn-xs btn-ghost"
                onClick={() =>
                  api.revealServiceLog(service.name, errors.peek()).catch((e) => (error.value = String(e)))
                }
              >
                {capabilities.hasFinder ? t('packageDetail.revealInFinder') : t('common.openFolder')}
              </button>
            )}
          </div>
          {error.value && <ErrorAlert title={t('services.logError')} message={error.value} bee={false} />}
          {!log.value ? (
            !error.value && <LoadingRow bee={false}>{t('common.loading')}</LoadingRow>
          ) : log.value.text === '' ? (
            <p className="text-base-content/60">{t('services.logEmpty')}</p>
          ) : (
            <>
              {log.value.truncated && <p className="text-base-content/60">{t('services.logTail')}</p>}
              <pre
                ref={logEl}
                tabIndex={0}
                className="max-h-64 overflow-y-auto rounded-box bg-base-100 border border-base-300 p-3 whitespace-pre-wrap break-all"
              >
                {log.value.text}
              </pre>
            </>
          )}
        </div>
      )}
    </div>
  )
}
