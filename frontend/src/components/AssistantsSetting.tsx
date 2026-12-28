import { untracked, useComputed, useSignal, useSignalEffect } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { api, type AssistantSetup } from '../lib/api'
import AssistantActivity from './AssistantActivity'
import ErrorAlert from './ErrorAlert'

type Permissions = AssistantSetup['permissions']

/** The JSON most assistant apps take, such as Claude Desktop, Cursor and VS Code. */
export function assistantConfig(path: string) {
  return JSON.stringify({ mcpServers: { mead: { command: path, args: ['--mcp'] } } }, null, 2)
}

/** Whether a tool is on: read tools default on, change tools off (same rule as the Go side). */
export function toolOn(p: Permissions, tool: string, isChange: boolean) {
  return p.tools?.[tool] ?? !isChange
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

  async function save(change: Partial<Permissions>) {
    if (!setup.value) return
    const permissions = { ...setup.value.permissions, ...change }
    setup.value = { ...setup.value, permissions }
    busy.value = true
    error.value = null
    try {
      await api.setAssistantPermissions(permissions)
    } catch (e) {
      error.value = String(e)
    } finally {
      busy.value = false
      load()
    }
  }

  function setTool(tool: string, on: boolean) {
    void save({ tools: { ...setup.value!.permissions.tools, [tool]: on } })
  }

  const p = setup.value?.permissions
  const toggle = (id: string, label: string, checked: boolean, onChange: (on: boolean) => void, hint?: string) => (
    <div key={id}>
      <label className="grid grid-cols-[auto_1fr] items-center gap-x-3 py-1 cursor-pointer w-fit max-w-full">
        <input
          type="checkbox"
          className="toggle toggle-primary toggle-sm"
          checked={checked}
          disabled={busy.value || (id !== 'enabled' && !p?.enabled)}
          onChange={(e) => onChange(e.currentTarget.checked)}
        />
        <span className="text-sm">{label}</span>
        {hint && <span className="col-start-2 text-xs text-base-content/50">{hint}</span>}
      </label>
    </div>
  )

  return (
    <div className="card card-border bg-base-200 shadow-card">
      <div data-guide="settings-assistants" className="card-body">
        <h3 className="card-title text-[15px] font-semibold">{t('settings.assistantsTitle')}</h3>
        <p className="text-sm text-base-content/70">{t('settings.assistantsDescription')}</p>
        {snippets.value.map((s) => (
          <div key={s.id}>
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="text-xs font-medium text-base-content/60">{s.label}</span>
              <button type="button" className="btn btn-xs btn-ghost" onClick={() => copy(s.id, s.text)}>
                {copied.value === s.id ? t('settings.assistantsCopied') : t('settings.assistantsCopy')}
              </button>
            </div>
            <pre className="bg-base-300 rounded-box p-2 text-xs font-mono whitespace-pre-wrap break-all select-text">
              {s.text}
            </pre>
          </div>
        ))}
        {setup.value && p && (
          <div className="space-y-3 mt-1">
            {toggle('enabled', t('settings.assistantsEnabled'), p.enabled, (on) => void save({ enabled: on }))}
            <fieldset className={p.enabled ? '' : 'opacity-50'}>
              <legend className="text-xs font-medium uppercase text-base-content/60 mb-1">
                {t('settings.assistantsSeeTitle')}
              </legend>
              {setup.value.readTools.map((tool) =>
                toggle(tool, t(`settings.assistantsTool.${tool}`), toolOn(p, tool, false), (on) => setTool(tool, on))
              )}
              {toggle(
                'shareNotes',
                t('settings.assistantsShareNotes'),
                p.shareNotes,
                (on) => void save({ shareNotes: on }),
                t('settings.assistantsShareNotesHint')
              )}
            </fieldset>
            <fieldset className={p.enabled ? '' : 'opacity-50'}>
              <legend className="text-xs font-medium uppercase text-base-content/60 mb-1">
                {t('settings.assistantsChangeTitle')}
              </legend>
              {setup.value.changeTools.map((tool) =>
                toggle(tool, t(`settings.assistantsTool.${tool}`), toolOn(p, tool, true), (on) => setTool(tool, on))
              )}
              {toggle(
                'otherTaps',
                t('settings.assistantsOtherTaps'),
                p.otherTaps,
                (on) => void save({ otherTaps: on }),
                t('settings.assistantsOtherTapsHint')
              )}
              <p className="text-xs text-base-content/50 mt-1">{t('settings.assistantsApproveHint')}</p>
            </fieldset>
            <p className="text-xs text-base-content/50">{t('settings.assistantsReconnectHint')}</p>
            {(setup.value?.homebrewServer?.length ?? 0) > 0 && (
              <div role="alert" className="alert alert-warning alert-soft text-sm">
                {t('settings.assistantsHomebrewServer', { assistants: setup.value!.homebrewServer.join(', ') })}
              </div>
            )}
            <AssistantActivity />
          </div>
        )}
        {error.value && (
          <ErrorAlert title={t('settings.assistantsFailed')} message={error.value} className="text-sm" bee={false} />
        )}
      </div>
    </div>
  )
}
