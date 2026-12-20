import { untracked, useComputed, useSignal, useSignalEffect } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { api, type AssistantSetup } from '../lib/api'
import ErrorAlert from './ErrorAlert'

/** The JSON most assistant apps take, such as Claude Desktop, Cursor and VS Code. */
export function assistantConfig(path: string) {
  return JSON.stringify({ mcpServers: { mead: { command: path, args: ['--mcp'] } } }, null, 2)
}

/** Settings card for connecting AI assistants to mead over MCP (see internal/mcpserver). */
export default function AssistantsSetting() {
  const { t } = useTranslation()
  const setup = useSignal<AssistantSetup | null>(null)
  const copied = useSignal<string | null>(null)
  const busy = useSignal(false)
  const error = useSignal<string | null>(null)

  function load() {
    api
      .assistantSetup()
      .then((s) => (setup.value = s))
      .catch((e) => (error.value = String(e)))
  }
  useSignalEffect(() => untracked(load))

  const snippets = useComputed(() =>
    setup.value
      ? [
          {
            id: 'claude',
            label: t('settings.assistantsClaudeCode'),
            text: `claude mcp add mead -- ${setup.value.command}`,
          },
          { id: 'json', label: t('settings.assistantsOtherApps'), text: assistantConfig(setup.value.path) },
        ]
      : []
  )

  async function copy(id: string, text: string) {
    // The app copies natively; a browser (the server build) has its own clipboard.
    const ok =
      (await api.copyText(text).catch(() => false)) ||
      (await navigator.clipboard?.writeText(text).then(
        () => true,
        () => false
      ))
    if (ok) {
      copied.value = id
      setTimeout(() => (copied.value = null), 2000)
    }
  }

  async function toggle(allow: boolean) {
    busy.value = true
    error.value = null
    if (setup.value) setup.value = { ...setup.value, allowChanges: allow }
    try {
      await api.setAssistantChanges(allow)
    } catch (e) {
      error.value = String(e)
    } finally {
      busy.value = false
      load()
    }
  }

  return (
    <div className="card bg-base-200">
      <div className="card-body">
        <h2 className="card-title text-base">{t('settings.assistantsTitle')}</h2>
        <p className="text-sm text-base-content/70">{t('settings.assistantsDescription')}</p>
        {snippets.value.map((s) => (
          <div key={s.id}>
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="text-xs font-medium text-base-content/60">{s.label}</span>
              <button className="btn btn-xs btn-ghost" onClick={() => copy(s.id, s.text)}>
                {copied.value === s.id ? t('settings.assistantsCopied') : t('settings.assistantsCopy')}
              </button>
            </div>
            <pre className="bg-base-300 rounded-box p-2 text-xs font-mono whitespace-pre-wrap break-all select-text">
              {s.text}
            </pre>
          </div>
        ))}
        {setup.value && (
          <>
            <label className="label cursor-pointer w-fit gap-3 mt-1">
              <input
                type="checkbox"
                className="toggle toggle-primary toggle-sm"
                checked={setup.value.allowChanges}
                disabled={busy.value}
                onChange={(e) => toggle(e.currentTarget.checked)}
              />
              <span className="text-sm">{t('settings.assistantsAllowChanges')}</span>
            </label>
            <p className="text-xs text-base-content/50">{t('settings.assistantsAllowChangesHint')}</p>
          </>
        )}
        {error.value && <ErrorAlert title={t('settings.assistantsFailed')} message={error.value} className="text-sm" />}
      </div>
    </div>
  )
}
