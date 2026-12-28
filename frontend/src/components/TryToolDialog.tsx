import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { useSignalRef } from '@preact/signals/utils'
import { useId } from 'preact/hooks'
import { useTranslation } from 'react-i18next'
import { Events } from '@wailsio/runtime'
import { api, type TryCommands, type TryPlan } from '../lib/api'
import { useModalDialog } from '../lib/useModalDialog'
import {
  DEFAULT_ARGS,
  appendLines,
  newTryId,
  outcomeOf,
  type Outcome,
  type TryDone,
  type TryOutput,
} from '../lib/tryTool'
import { useUninstall } from '../lib/useUninstall'
import { useConfirm } from '../context/ConfirmContext'
import { bump } from '../context/RefreshSignal'
import { HoldToolbar } from '../context/ToolbarSignal'
import DialogBackdrop from './DialogBackdrop'
import { BeakerIcon, PlayIcon, SquareIcon, TrashIcon } from './Icons'

interface Props {
  /** The formula to try. Casks (apps) can't be tried. */
  name: string
  /** Whether it is installed now. When it isn't, running it installs it. */
  installed: boolean
  /** The program to fill in, when the person chose one. Otherwise the one the formula provides. */
  command?: string
  onClose: () => void
}

interface Line {
  text: string
  stream: 'stdout' | 'stderr'
}

/**
 * Runs one command from a formula with brew exec, once, when the person presses Run, and
 * shows what it prints. It shows the exact command first and says what is downloaded and kept:
 * brew exec installs a formula that isn't installed, and leaves it installed.
 */
export default function TryToolDialog({ name, installed, command: initialCommand = '', onClose }: Props) {
  const { t } = useTranslation()
  const uid = useId()
  const confirm = useConfirm()
  const uninstall = useUninstall()
  const command = useSignal(initialCommand)
  const args = useSignal(DEFAULT_ARGS)
  const allowNetwork = useSignal(false)
  const choices = useSignal<TryCommands | null>(null)
  const plan = useSignal<TryPlan | null>(null)
  const planError = useSignal<string | null>(null)
  const runId = useSignal<string | null>(null)
  const running = useSignal(false)
  const lines = useSignal<Line[]>([])
  const done = useSignal<TryDone | null>(null)
  const startError = useSignal<string | null>(null)
  // Whether the formula is installed once a try that had to install it ended.
  const keptInstalled = useSignal(false)
  const removed = useSignal(false)
  const removing = useSignal(false)
  const logEl = useSignalRef<HTMLDivElement | null>(null)

  // Closing the panel stops what is running. This is the one place that does it.
  const close = () => {
    const id = runId.peek()
    if (id && running.peek()) void api.tryCancel(id).catch(() => {})
    onClose()
  }
  const { ref: dialogRef, onCancel } = useModalDialog(close)

  // The programs the formula provides, when known. The command is filled in with the one to use,
  // unless the person has typed one by then.
  useSignalEffect(() => {
    let current = true
    api
      .tryCommands(name)
      .then((c) => {
        if (!current || !c) return
        choices.value = c
        if (c.default && !untracked(() => command.value)) command.value = c.default
      })
      .catch(() => {})
    return () => {
      current = false
    }
  })

  // The exact command, worked out by Go as the fields change. The newest answer wins.
  useSignalEffect(() => {
    const cmd = command.value
    const line = args.value
    const net = allowNetwork.value
    let current = true
    const handle = setTimeout(() => {
      api
        .tryPlan(name, cmd, line, net)
        .then((p) => {
          if (!current) return
          plan.value = p
          planError.value = null
        })
        .catch((e) => {
          if (!current) return
          plan.value = null
          planError.value = String(e).replace(/^Error:\s*/, '')
        })
    }, 120)
    return () => {
      current = false
      clearTimeout(handle)
    }
  })

  // What the running try prints. Events carry the try's id, so another panel's output is ignored.
  useSignalEffect(() => {
    const offOutput = Events.On('try:output', (e: { data: TryOutput }) => {
      if (e.data.id !== runId.peek()) return
      lines.value = appendLines(lines.peek(), { text: e.data.line, stream: e.data.stream })
    })
    const offDone = Events.On('try:done', (e: { data: TryDone }) => {
      if (e.data.id !== runId.peek()) return
      running.value = false
      done.value = e.data
      if (!e.data.wasInstalled && !e.data.dryRun) {
        void api
          .getInfo(name, false)
          .then((p) => (keptInstalled.value = p.installed))
          .catch(() => {})
          .finally(bump)
      }
    })
    return () => {
      offOutput()
      offDone()
    }
  })

  // Stops a try that is still running if this panel goes away without Close.
  useSignalEffect(
    () => () =>
      untracked(() => {
        const id = runId.peek()
        if (id && running.peek()) void api.tryCancel(id).catch(() => {})
      })
  )

  // Follows the output down as it grows, until the person scrolls up to read. Scrolling back to
  // the end follows again. The scroll waits a tick, so the new lines are drawn first.
  const follow = useSignal(true)
  useSignalEffect(() => {
    void lines.value
    return untracked(() => {
      const el = logEl.peek()
      if (!el || !follow.peek()) return
      const handle = setTimeout(() => (el.scrollTop = el.scrollHeight))
      return () => clearTimeout(handle)
    })
  })

  async function run() {
    if (running.value || !plan.value) return
    const id = newTryId()
    runId.value = id
    lines.value = []
    done.value = null
    startError.value = null
    keptInstalled.value = false
    removed.value = false
    follow.value = true
    running.value = true
    try {
      await api.tryRun(id, name, command.value, args.value, allowNetwork.value)
    } catch (e) {
      running.value = false
      startError.value = String(e).replace(/^Error:\s*/, '')
    }
  }

  function stop() {
    const id = runId.peek()
    if (id) void api.tryCancel(id).catch(() => {})
  }

  async function removeIt() {
    const { ok } = await confirm({
      title: t('packageDetail.confirmUninstallTitle', { name }),
      body: t('tryTool.removeConfirmBody', { name }),
      confirmLabel: t('common.uninstall'),
      danger: true,
    })
    if (!ok) return
    removing.value = true
    try {
      await uninstall(
        { name, isCask: false, zap: false, force: false },
        {
          title: t('packageDetail.elevateUninstallTitle'),
          body: t('packageDetail.elevateUninstallBody'),
          confirmLabel: t('packageDetail.elevateUninstallConfirmLabel'),
        }
      )
      // The job's own result says little about the Mac, so ask whether it is gone.
      const pkg = await api.getInfo(name, false).catch(() => null)
      if (pkg && !pkg.installed) {
        removed.value = true
        keptInstalled.value = false
      }
    } finally {
      removing.value = false
      bump()
    }
  }

  const label = (what: string) => `${uid}-${what}`
  const d = done.value
  const outcome: Outcome | null = d ? outcomeOf(d) : null
  const status = outcome
    ? t(`tryTool.outcome.${outcome}`, { code: d?.exitCode, seconds: 60, command: command.value || name })
    : null

  return (
    <dialog className="modal" ref={dialogRef} onCancel={onCancel} aria-labelledby={label('title')}>
      <HoldToolbar />
      <div className="modal-box max-w-2xl">
        <h3 id={label('title')} className="font-bold text-lg flex items-center gap-2">
          <BeakerIcon className="size-5" />
          {t('tryTool.title', { name })}
        </h3>
        <p className="text-sm text-base-content/70 pt-1">{t('tryTool.intro', { name })}</p>

        <div
          className="rounded-box border border-base-300 bg-base-200 p-3 mt-3 space-y-1 text-sm"
          data-testid="try-notes"
        >
          <p className={installed ? undefined : 'font-medium'}>
            {installed ? t('tryTool.noteInstalled', { name }) : t('tryTool.noteNotInstalled', { name })}
          </p>
          <p className="text-base-content/70">{t('tryTool.noteSandbox')}</p>
        </div>

        <form
          className="space-y-3 pt-3"
          onSubmit={(e) => {
            e.preventDefault()
            void run()
          }}
        >
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <div className="space-y-1">
              <label htmlFor={label('command')} className="text-sm font-medium">
                {t('tryTool.command')}
              </label>
              <input
                id={label('command')}
                type="text"
                className="input input-sm w-full font-mono"
                value={command.value}
                placeholder={choices.value?.default || name.slice(name.lastIndexOf('/') + 1).replace(/@.*/, '')}
                spellcheck={false}
                autocapitalize="off"
                autocomplete="off"
                disabled={running.value}
                list={choices.value?.commands?.length ? label('commands') : undefined}
                aria-describedby={label('command-hint')}
                onInput={(e) => (command.value = e.currentTarget.value.trim())}
              />
              {!!choices.value?.commands?.length && (
                <datalist id={label('commands')}>
                  {choices.value.commands.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              )}
            </div>
            <div className="space-y-1">
              <label htmlFor={label('args')} className="text-sm font-medium">
                {t('tryTool.args')}
              </label>
              <input
                id={label('args')}
                type="text"
                className="input input-sm w-full font-mono"
                value={args.value}
                placeholder="--help"
                spellcheck={false}
                autocapitalize="off"
                autocomplete="off"
                disabled={running.value}
                aria-describedby={label('args-hint')}
                onInput={(e) => (args.value = e.currentTarget.value)}
              />
            </div>
          </div>
          <p id={label('command-hint')} className="text-xs text-base-content/60">
            {t('tryTool.commandHint')}
            {choices.value?.guessed && <> {t('tryTool.commandGuess')}</>}
          </p>
          <p id={label('args-hint')} className="text-xs text-base-content/60">
            {t('tryTool.argsHint')}
          </p>
          <label className="flex items-center gap-2 text-sm cursor-pointer w-fit">
            <input
              type="checkbox"
              className="checkbox checkbox-sm"
              checked={allowNetwork.value}
              disabled={running.value}
              onChange={(e) => (allowNetwork.value = e.currentTarget.checked)}
            />
            {t('tryTool.allowNetwork')}
          </label>

          <div className="space-y-1">
            <div id={label('plan-label')} className="text-sm font-medium">
              {t('tryTool.willRun')}
            </div>
            <div aria-live="polite">
              {planError.value ? (
                <p className="text-sm text-error">{planError.value}</p>
              ) : (
                <pre
                  aria-labelledby={label('plan-label')}
                  className="rounded-box bg-base-300 p-3 text-xs font-mono whitespace-pre-wrap break-all min-h-10"
                >
                  {plan.value?.display ?? ''}
                </pre>
              )}
            </div>
          </div>

          {(lines.value.length > 0 || running.value || d) && (
            <div className="space-y-1">
              <div id={label('out-label')} className="text-sm font-medium flex items-center gap-2">
                {t('tryTool.output')}
                {running.value && <span className="loading loading-spinner loading-xs" aria-hidden="true" />}
              </div>
              <div
                ref={logEl}
                onScroll={(e) => {
                  const el = e.currentTarget
                  follow.value = el.scrollHeight - el.scrollTop - el.clientHeight < 24
                }}
                role="log"
                aria-labelledby={label('out-label')}
                tabIndex={0}
                className="rounded-box bg-base-300 p-3 text-xs font-mono h-56 overflow-auto whitespace-pre-wrap break-all"
              >
                {lines.value.map((l, i) => (
                  <div key={i} className={l.stream === 'stderr' ? 'text-warning' : undefined}>
                    {l.text || '\u00a0'}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div aria-live="polite" className="space-y-2">
            {startError.value && (
              <p role="alert" className="text-sm text-error">
                {startError.value}
              </p>
            )}
            {status && (
              <p className={`text-sm ${outcome === 'ok' || outcome === 'dryRun' ? 'text-success' : 'text-error'}`}>
                {status}
              </p>
            )}
            {outcome === 'notFound' && <p className="text-sm text-base-content/70">{t('tryTool.notFoundHint')}</p>}
            {keptInstalled.value && !removed.value && (
              <div className="rounded-box border border-base-300 bg-base-200 p-3 text-sm flex flex-wrap items-center gap-3">
                <span className="grow min-w-48">{t('tryTool.keptNote', { name })}</span>
                <button
                  type="button"
                  className="btn btn-sm btn-error btn-outline"
                  disabled={removing.value}
                  onClick={() => void removeIt()}
                >
                  {removing.value ? (
                    <span className="loading loading-spinner loading-xs" />
                  ) : (
                    <TrashIcon className="size-4" />
                  )}
                  {t('tryTool.remove', { name })}
                </button>
              </div>
            )}
            {removed.value && <p className="text-sm text-success">{t('tryTool.removed', { name })}</p>}
          </div>

          <div className="modal-action">
            <button type="button" className="btn" onClick={close}>
              {t('common.close')}
            </button>
            {running.value ? (
              <button type="button" className="btn btn-warning" onClick={stop}>
                <SquareIcon className="size-4" /> {t('tryTool.stop')}
              </button>
            ) : (
              <button type="submit" className="btn btn-primary" disabled={!plan.value || !!planError.value}>
                <PlayIcon className="size-4" /> {t('tryTool.run')}
              </button>
            )}
          </div>
        </form>
      </div>
      <DialogBackdrop onClose={close} />
    </dialog>
  )
}
