import { useSignal } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { api, type AssistantActivity as Activity } from '../lib/api'

/** What assistants asked mead lately, from the log the MCP server keeps (see internal/mcpserver/activity.go). */
export default function AssistantActivity() {
  const { t, i18n } = useTranslation()
  const entries = useSignal<Activity[] | null>(null)
  const error = useSignal<string | null>(null)

  function load() {
    api
      .assistantActivity()
      .then((list) => (entries.value = list))
      .catch((e) => (error.value = String(e)))
  }

  async function clear() {
    try {
      await api.clearAssistantActivity()
      entries.value = []
    } catch (e) {
      error.value = String(e)
    }
  }

  const when = (time: string) =>
    new Date(time).toLocaleString(i18n.language, { dateStyle: 'short', timeStyle: 'short' })

  return (
    <details
      className="text-sm"
      onToggle={(e) => {
        if ((e.currentTarget as HTMLDetailsElement).open) load()
      }}
    >
      <summary className="cursor-pointer text-xs font-medium uppercase text-base-content/60">
        {t('settings.assistantsActivityTitle')}
      </summary>
      <div className="mt-2 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-base-content/50">{t('settings.assistantsActivityHint')}</p>
          {entries.value && entries.value.length > 0 && (
            <button type="button" className="btn btn-xs btn-ghost" onClick={() => void clear()}>
              {t('settings.assistantsActivityClear')}
            </button>
          )}
        </div>
        {error.value && <p className="text-xs text-error">{error.value}</p>}
        {entries.value?.length === 0 && (
          <p className="text-xs text-base-content/60">{t('settings.assistantsActivityEmpty')}</p>
        )}
        {entries.value && entries.value.length > 0 && (
          <ul className="max-h-64 overflow-y-auto divide-y divide-base-300 rounded-box bg-base-300/40">
            {entries.value.map((a, i) => (
              <li key={`${a.time}-${i}`} className="px-2 py-1 text-xs flex flex-wrap items-baseline gap-x-2">
                <span className="text-base-content/50 tabular-nums">{when(a.time)}</span>
                <span className="font-medium">{a.assistant}</span>
                <span className="font-mono">{a.tool}</span>
                {a.asked && <span className="font-mono text-base-content/60 break-all">{a.asked}</span>}
                {a.outcome !== 'answered' && (
                  <span className={`badge badge-xs ${a.outcome === 'off' ? 'badge-ghost' : 'badge-warning'}`}>
                    {t(a.outcome === 'off' ? 'settings.assistantsActivityOff' : 'settings.assistantsActivityFailed')}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  )
}
