import { untracked, useComputed, useSignal, useSignalEffect, type ReadonlySignal } from '@preact/signals'
import { Trans, useTranslation } from 'react-i18next'
import { api, type InstallCommand, type InstallOption } from '../lib/api'
import {
  chosenOf,
  compiles,
  headWithheld,
  needsAcknowledgement,
  toggled,
  visibleOptions,
  type OptionContext,
} from '../lib/installOptions'
import { AlertIcon } from './Icons'

/**
 * What the Options part of an install or reinstall confirm knows: the options
 * brew allows, which are ticked, the exact command they make, and whether
 * everything needed to go ahead has been done.
 */
export function useInstallOptions(
  command: InstallCommand,
  name: string,
  isCask: boolean,
  context: ReadonlySignal<OptionContext>
) {
  const choices = useSignal<InstallOption[]>([])
  const selected = useSignal<string[]>([])
  const remembered = useSignal<string[]>([])
  const loaded = useSignal(false)
  const initiallyOpen = useSignal(false)
  const acknowledged = useSignal(false)
  const commandLine = useSignal('')
  const commandError = useSignal('')

  const shown = useComputed(() => visibleOptions(choices.value, context.value))
  const chosen = useComputed(() => chosenOf(selected.value, shown.value))
  /** Ticked but not yet confirmed: ignore-dependencies asks twice. */
  const blocked = useComputed(() => needsAcknowledgement(chosen.value) && !acknowledged.value)

  useSignalEffect(() => {
    let open = true
    untracked(() => {
      Promise.all([api.installOptionChoices(command, isCask), api.savedInstallOptions(command, name, isCask)])
        .then(([all, saved]) => {
          if (!open) return
          choices.value = all ?? []
          selected.value = saved ?? []
          remembered.value = saved ?? []
          initiallyOpen.value = (saved ?? []).length > 0
        })
        .catch(() => undefined)
        .finally(() => open && (loaded.value = true))
    })
    return () => {
      open = false
    }
  })

  // The command is made by Go, so what is shown is what runs.
  useSignalEffect(() => {
    const ids = chosen.value
    let open = true
    untracked(() => {
      api
        .installCommandLine(command, name, isCask, ids)
        .then((line) => {
          if (!open) return
          commandLine.value = line
          commandError.value = ''
        })
        .catch((e) => open && (commandError.value = String(e)))
    })
    return () => {
      open = false
    }
  })

  function set(option: InstallOption, on: boolean) {
    selected.value = toggled(chosen.value, option, on)
    if (option.id === 'ignore-dependencies') acknowledged.value = false
  }

  async function reset() {
    selected.value = []
    remembered.value = []
    acknowledged.value = false
    await api.forgetInstallOptions(command, name, isCask).catch(() => undefined)
  }

  return {
    choices,
    shown,
    chosen,
    remembered,
    initiallyOpen,
    loaded,
    acknowledged,
    blocked,
    commandLine,
    commandError,
    set,
    reset,
  }
}

export type InstallOptionsState = ReturnType<typeof useInstallOptions>

interface Props {
  state: InstallOptionsState
  command: InstallCommand
  context: ReadonlySignal<OptionContext>
}

/**
 * The Options disclosure and the command that will run, for the install and
 * reinstall confirms. It is closed unless options were remembered for this
 * package. What each option does is said next to it, and the ones that
 * compile software or skip Homebrew's checks say so in a warning.
 */
export default function InstallOptionsPanel({ state, command, context }: Props) {
  const { t } = useTranslation()
  const chosen = state.chosen.value
  const withheld = headWithheld(context.value)
  if (state.loaded.value && state.shown.value.length === 0 && !withheld) {
    return <CommandLine state={state} />
  }
  return (
    <div className="flex flex-col gap-2" data-testid="install-options">
      <details
        key={state.loaded.value ? 'loaded' : 'loading'}
        open={state.initiallyOpen.value}
        className="rounded-box border border-base-300 bg-floor"
      >
        <summary
          data-guide="install-options"
          className="cursor-pointer p-3 flex items-center gap-2 text-sm font-medium"
        >
          <span className="flex-1 min-w-0">{t('installOptions.title')}</span>
          {chosen.length > 0 && (
            <span className="badge badge-sm badge-primary badge-soft">
              {t('installOptions.chosen', { count: chosen.length })}
            </span>
          )}
        </summary>
        <div className="px-3 pb-3 flex flex-col gap-3">
          {withheld && <p className="text-xs text-base-content/70">{t('installOptions.headWithheld')}</p>}
          {compiles(chosen) && (
            <div role="note" className="alert alert-warning alert-soft text-sm items-start">
              <AlertIcon className="size-4 mt-0.5" />
              <span>{t('installOptions.buildWarning')}</span>
            </div>
          )}
          {needsAcknowledgement(chosen) && (
            <div role="alert" className="alert alert-error alert-soft text-sm items-start">
              <AlertIcon className="size-4 mt-0.5" />
              <div className="flex flex-col gap-2">
                <span>{t('installOptions.ignoreWarning')}</span>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    className="checkbox checkbox-sm"
                    checked={state.acknowledged.value}
                    onChange={(e) => (state.acknowledged.value = e.currentTarget.checked)}
                  />
                  <span className="font-medium">{t('installOptions.ignoreAcknowledge')}</span>
                </label>
              </div>
            </div>
          )}
          <fieldset className="grid gap-x-4 gap-y-3 sm:grid-cols-2" aria-label={t('installOptions.title')}>
            {state.shown.value.map((o) => {
              const id = `install-option-${command}-${o.id}`
              const conflict = (o.conflicts ?? [])
                .map((c) => state.shown.value.find((x) => x.id === c))
                .find((x) => x && chosen.includes(x.id))
              return (
                <div key={o.id} className="flex items-start gap-2">
                  <input
                    id={id}
                    type="checkbox"
                    className="checkbox checkbox-sm mt-0.5"
                    checked={chosen.includes(o.id)}
                    disabled={Boolean(conflict)}
                    aria-describedby={`${id}-hint`}
                    onChange={(e) => state.set(o, e.currentTarget.checked)}
                  />
                  <div className="min-w-0 flex-1 text-sm">
                    <label htmlFor={id} className="cursor-pointer">
                      <span className="font-medium">{t(`installOptions.labels.${o.id}`)}</span>{' '}
                      <code className="font-mono text-xs text-base-content/70 whitespace-nowrap">{o.flag}</code>
                    </label>
                    <span id={`${id}-hint`} className="block text-xs text-base-content/70">
                      {t(`installOptions.hints.${o.id}`)}
                      {conflict && (
                        <>
                          {' '}
                          <Trans
                            i18nKey="installOptions.conflict"
                            values={{ flag: conflict.flag }}
                            components={{ flag: <code className="font-mono" /> } as any}
                          />
                        </>
                      )}
                    </span>
                  </div>
                </div>
              )
            })}
          </fieldset>
          <div className="flex items-center gap-2">
            {state.remembered.value.length > 0 && chosen.join() === state.remembered.value.join() && (
              <span className="text-xs text-base-content/70 flex-1">{t('installOptions.remembered')}</span>
            )}
            <span className="flex-1" />
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              disabled={chosen.length === 0 && state.remembered.value.length === 0}
              onClick={() => void state.reset()}
            >
              {t('installOptions.reset')}
            </button>
          </div>
        </div>
      </details>
      <CommandLine state={state} />
    </div>
  )
}

/** The exact command, from Go. */
function CommandLine({ state }: { state: InstallOptionsState }) {
  const { t } = useTranslation()
  if (state.commandError.value) {
    return (
      <p role="alert" className="text-xs text-error break-words">
        {state.commandError.value}
      </p>
    )
  }
  if (!state.commandLine.value) return null
  return (
    <p className="text-xs text-base-content/70" data-testid="install-command" data-guide="install-command">
      <span className="font-medium">{t('installOptions.willRun')}</span>{' '}
      <code className="font-mono break-all text-base-content">{state.commandLine.value}</code>
    </p>
  )
}
