import { useSignal } from '@preact/signals'
import { useId } from 'preact/hooks'
import { useTranslation } from 'react-i18next'
import { api, type CheckResult, type CustomAgent } from '../lib/api'
import { argsToText, checkReasonKey, envToText, toCustomAgent } from '../lib/customAssistant'
import { useModalDialog } from '../lib/useModalDialog'
import { HoldToolbar } from '../context/ToolbarSignal'
import { CheckIcon, AlertIcon } from './Icons'

interface Props {
  /** The assistant to change, or null to add one. */
  agent: CustomAgent | null
  onClose: () => void
  /** Called after it was saved. */
  onSaved: (id: string, name: string) => void
}

/**
 * Add or edit an assistant (docs/assistant.md). Saving starts the program, does the protocol
 * handshake and stops it again, and says in plain words how that went. A program that failed the
 * check can still be kept on purpose, for one that isn't installed yet.
 */
export default function CustomAssistantDialog({ agent, onClose, onSaved }: Props) {
  const { t } = useTranslation()
  const uid = useId()
  const name = useSignal(agent?.name ?? '')
  const command = useSignal(agent?.command ?? '')
  const args = useSignal(argsToText(agent?.args ?? []))
  const env = useSignal(envToText(agent?.env ?? {}))
  const envOpen = Object.keys(agent?.env ?? {}).length > 0
  const busy = useSignal<'' | 'check' | 'save'>('')
  const result = useSignal<CheckResult | null>(null)
  const checked = useSignal({ name: '', command: '' })
  const saved = useSignal<string | null>(null)
  const formError = useSignal<string | null>(null)
  const { ref: dialogRef, onCancel } = useModalDialog(onClose)

  function form() {
    const { agent: a, badEnvLine } = toCustomAgent({
      id: agent?.id ?? '',
      name: name.value,
      command: command.value,
      args: args.value,
      env: env.value,
    })
    if (!a.name || !a.command) {
      formError.value = t('settings.chatFormNeeded')
      return null
    }
    if (badEnvLine) {
      formError.value = t('settings.chatFormEnvBad', { line: badEnvLine })
      return null
    }
    formError.value = null
    return a
  }

  async function run(kind: 'check' | 'save', force = false) {
    const a = form()
    if (!a) return
    busy.value = kind
    result.value = null
    checked.value = { name: a.name, command: a.command }
    try {
      if (kind === 'check') {
        result.value = await api.checkAssistant(a)
      } else {
        const r = await api.saveAssistant(a, force)
        result.value = r.check
        if (r.saved) {
          saved.value = r.id
          onSaved(r.id, a.name)
          // A clean result needs no reading. One that needs a sign-in has something to say.
          if (!r.check.reason || force) onClose()
        }
      }
    } catch (e) {
      formError.value = String(e)
    } finally {
      busy.value = ''
    }
  }

  async function choose() {
    try {
      const path = await api.pickAssistantProgram()
      if (!path) return
      command.value = path
      if (!name.peek().trim()) name.value = path.split('/').pop() ?? ''
      result.value = null
    } catch (e) {
      formError.value = String(e)
    }
  }

  const r = result.value
  const ok = r?.ok === true
  const label = (what: string) => `${uid}-${what}`
  const describe = (c: CheckResult) => {
    const key = c.ok && !c.reason ? 'settings.chatCheckOk' : (checkReasonKey[c.reason] ?? 'settings.chatCheckFailed')
    return t(key, { name: c.name || checked.value.name, command: checked.value.command })
  }

  return (
    <dialog className="modal" ref={dialogRef} onCancel={onCancel} aria-labelledby={label('title')}>
      <HoldToolbar />
      <div className="modal-box max-w-xl">
        <h3 id={label('title')} className="font-bold text-lg">
          {agent ? t('settings.chatFormEditTitle', { name: agent.name }) : t('settings.chatFormAddTitle')}
        </h3>
        <form
          className="space-y-3 pt-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (saved.value) onClose()
            else void run('save')
          }}
        >
          <div className="space-y-1">
            <label htmlFor={label('name')} className="text-sm font-medium">
              {t('settings.chatFormName')}
            </label>
            <input
              id={label('name')}
              type="text"
              className="input input-sm w-full"
              value={name.value}
              autocomplete="off"
              onInput={(e) => (name.value = e.currentTarget.value)}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor={label('command')} className="text-sm font-medium">
              {t('settings.chatFormCommand')}
            </label>
            <div className="flex gap-2">
              <input
                id={label('command')}
                type="text"
                className="input input-sm w-full font-mono"
                value={command.value}
                placeholder="/opt/homebrew/bin/my-agent"
                spellcheck={false}
                autocapitalize="off"
                autocomplete="off"
                aria-describedby={label('command-hint')}
                onInput={(e) => {
                  command.value = e.currentTarget.value
                  result.value = null
                }}
              />
              <button type="button" className="btn btn-sm" onClick={() => void choose()}>
                {t('settings.chatFormChoose')}
              </button>
            </div>
            <p id={label('command-hint')} className="text-xs text-base-content/60">
              {t('settings.chatFormCommandHint')}
            </p>
          </div>
          <div className="space-y-1">
            <label htmlFor={label('args')} className="text-sm font-medium">
              {t('settings.chatFormArgs')}
            </label>
            <input
              id={label('args')}
              type="text"
              className="input input-sm w-full font-mono"
              value={args.value}
              placeholder="--acp"
              spellcheck={false}
              autocapitalize="off"
              autocomplete="off"
              aria-describedby={label('args-hint')}
              onInput={(e) => {
                args.value = e.currentTarget.value
                result.value = null
              }}
            />
            <p id={label('args-hint')} className="text-xs text-base-content/60">
              {t('settings.chatFormArgsHint')}
            </p>
          </div>
          <details className="text-sm" open={envOpen}>
            <summary className="cursor-pointer font-medium">{t('settings.chatFormEnv')}</summary>
            <textarea
              aria-label={t('settings.chatFormEnv')}
              aria-describedby={label('env-hint')}
              className="textarea textarea-sm w-full font-mono mt-2"
              rows={3}
              value={env.value}
              placeholder="NAME=value"
              spellcheck={false}
              autocapitalize="off"
              onInput={(e) => (env.value = e.currentTarget.value)}
            />
            <p id={label('env-hint')} className="text-xs text-base-content/60">
              {t('settings.chatFormEnvHint')}
            </p>
          </details>
          <div aria-live="polite" className="space-y-2">
            {busy.value && (
              <p role="status" className="flex items-center gap-2 text-sm text-base-content/70">
                <span className="loading loading-spinner loading-sm" />
                {t('settings.chatFormChecking', { name: name.value.trim() || command.value.trim() })}
              </p>
            )}
            {formError.value && (
              <div role="alert" className="alert alert-error alert-soft text-sm">
                {formError.value}
              </div>
            )}
            {r && !busy.value && (
              <div
                role="status"
                data-testid="check-result"
                className={`alert alert-soft text-sm ${ok ? (r.reason ? 'alert-warning' : 'alert-success') : 'alert-error'}`}
              >
                {ok && !r.reason ? <CheckIcon className="size-5" /> : <AlertIcon className="size-5" />}
                <div>
                  <p>{describe(r)}</p>
                  {r.detail && (
                    <p className="mt-1 font-mono text-xs break-all">
                      {t('settings.chatCheckDetail', { detail: r.detail })}
                    </p>
                  )}
                  {!ok && !saved.value && (
                    <button type="button" className="btn btn-xs mt-2" onClick={() => void run('save', true)}>
                      {t('settings.chatFormSaveAnyway')}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
          <div className="modal-action items-center mt-2">
            {saved.value ? (
              <button type="submit" className="btn btn-primary">
                {t('common.close')}
              </button>
            ) : (
              <>
                <button type="button" className="btn" onClick={onClose}>
                  {t('common.cancel')}
                </button>
                <button type="button" className="btn" disabled={!!busy.value} onClick={() => void run('check')}>
                  {t('settings.chatFormCheck')}
                </button>
                <button type="submit" className="btn btn-primary" disabled={!!busy.value}>
                  {t('settings.chatFormSave')}
                </button>
              </>
            )}
          </div>
        </form>
      </div>
    </dialog>
  )
}
