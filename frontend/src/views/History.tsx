import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { api, HistoryEntry } from '../lib/api'
import { useConfirm } from '../context/ConfirmContext'
import { CheckIcon, ClockIcon, TrashIcon, XIcon } from '../components/Icons'
import LoadingRow from '../components/LoadingRow'
import EmptyState from '../components/EmptyState'
import PageTitle from '../components/PageTitle'

export default function History() {
  const { t } = useTranslation()
  const confirm = useConfirm()
  const entries = useSignal<HistoryEntry[] | null>(null)

  function load() {
    api.getUserData().then((d) => (entries.value = d.history ?? []))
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

  const sorted = [...(entries.value ?? [])].reverse()

  return (
    <div className="p-6 max-w-3xl">
      <div className="flex items-center justify-between mb-4">
        <div>
          <PageTitle>{t('history.title')}</PageTitle>
          <p className="text-base-content/60 text-sm">{t('history.subtitle')}</p>
        </div>
        {sorted.length > 0 && (
          <button className="btn btn-sm btn-ghost text-error" onClick={clear}>
            <TrashIcon className="size-4" /> {t('history.clearButton')}
          </button>
        )}
      </div>

      {entries.value === null ? (
        <LoadingRow>{t('common.loading')}</LoadingRow>
      ) : sorted.length === 0 ? (
        <EmptyState icon={ClockIcon}>{t('history.noActivity')}</EmptyState>
      ) : (
        <ul className="timeline timeline-vertical timeline-compact">
          {sorted.map((e, i) => (
            <li key={i}>
              {i > 0 && <hr />}
              <div className="timeline-start text-xs text-base-content/50 whitespace-nowrap">
                {new Date(e.time).toLocaleString()}
              </div>
              <div className="timeline-middle">
                {e.success ? <CheckIcon className="size-4 text-success" /> : <XIcon className="size-4 text-error" />}
              </div>
              <div className="timeline-end timeline-box">
                <span className="capitalize font-medium">{e.action}</span> {e.name}
                {e.isCask && (
                  <span className="badge badge-xs badge-secondary badge-outline ml-2">{t('history.caskBadge')}</span>
                )}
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
