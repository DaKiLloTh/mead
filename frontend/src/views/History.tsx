import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { api, HistoryEntry } from '../lib/api'
import { useConfirm } from '../context/ConfirmContext'
import { CheckIcon, ClockIcon, TrashIcon, DownloadIcon, XIcon } from '../components/Icons'
import { useJobs } from '../context/JobsContext'
import { bump } from '../context/RefreshSignal'
import { installOlderVersion } from '../lib/installOlder'
import { hasCaskUpgrade, upgradeIndexes } from '../lib/previousVersion'
import LoadingRow from '../components/LoadingRow'
import EmptyState from '../components/EmptyState'
import ErrorAlert from '../components/ErrorAlert'
import PageTitle from '../components/PageTitle'

export default function History() {
  const { t } = useTranslation()
  const confirm = useConfirm()
  const { runAction, notify } = useJobs()
  const busy = useSignal(false)
  const entries = useSignal<HistoryEntry[] | null>(null)
  const error = useSignal<string | null>(null)

  function load() {
    error.value = null
    api
      .getUserData()
      .then((d) => (entries.value = d.history ?? []))
      .catch((e) => (error.value = String(e)))
  }

  useSignalEffect(() => untracked(load))

  async function clear() {
    const { ok } = await confirm({
      title: t('history.confirmClearTitle'),
      confirmLabel: t('history.confirmClearLabel'),
      danger: true,
    })
    if (!ok) return
    await api.clearHistory()
    load()
  }

  async function installPrevious(e: HistoryEntry) {
    busy.value = true
    try {
      await installOlderVersion({ confirm, runAction, notify, t }, e.name, e.from ?? '', true)
    } finally {
      bump()
      load()
      busy.value = false
    }
  }

  const all = entries.value ?? []
  const previous = upgradeIndexes(all)
  const sorted = all.map((e, index) => ({ e, index })).reverse()

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-4">
        <div>
          <PageTitle>{t('history.title')}</PageTitle>
          <p className="text-(--text-muted) text-sm">{t('history.subtitle')}</p>
          {hasCaskUpgrade(all) && <p className="text-base-content/50 text-xs mt-1">{t('history.previousCaskNote')}</p>}
        </div>
        {sorted.length > 0 && (
          <button data-guide="history-clear" type="button" className="btn btn-sm btn-error" onClick={clear}>
            <TrashIcon className="size-4" /> {t('history.clearButton')}
          </button>
        )}
      </div>

      {error.value ? (
        <ErrorAlert title={t('history.errorTitle')} message={error.value} onRetry={load} />
      ) : entries.value === null ? (
        <LoadingRow>{t('common.loading')}</LoadingRow>
      ) : sorted.length === 0 ? (
        <EmptyState icon={ClockIcon}>{t('history.noActivity')}</EmptyState>
      ) : (
        <ul className="timeline timeline-vertical timeline-compact rounded-box border border-base-300 bg-base-200 shadow-card p-4">
          {sorted.map(({ e, index }, i) => (
            <li key={i}>
              {i > 0 && <hr />}
              <div className="timeline-start text-xs text-(--text-muted) whitespace-nowrap">
                {new Date(e.time).toLocaleString()}
              </div>
              <div className="timeline-middle">
                {e.success ? <CheckIcon className="size-4 text-success" /> : <XIcon className="size-4 text-error" />}
              </div>
              <div className="timeline-end timeline-box bg-surface-hi border-base-300">
                <span className="capitalize font-medium">{e.action}</span> {e.name}
                {e.isCask && (
                  <span className="badge badge-xs badge-secondary badge-outline ml-2">{t('history.caskBadge')}</span>
                )}
                {previous.has(index) && (
                  <button
                    data-guide="history-previous"
                    type="button"
                    className="btn btn-xs btn-ghost ml-2"
                    disabled={busy.value}
                    title={t('history.previousHint', { from: e.from, to: e.to })}
                    onClick={() => void installPrevious(e)}
                  >
                    <DownloadIcon className="size-3.5" /> {t('history.previousButton', { version: e.from })}
                  </button>
                )}
                {e.note === 'quit' && <span className="text-xs text-(--text-muted) ml-2">{t('history.noteQuit')}</span>}
                {e.via && (
                  <span className="badge badge-xs badge-outline ml-2">
                    {t('history.viaAssistant', { name: e.via })}
                  </span>
                )}
              </div>
              {i < sorted.length - 1 && <hr />}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
