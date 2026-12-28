import { useSignal, useSignalEffect, untracked } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { useJobs } from '../context/JobsContext'
import { api, type FormulaCommand, type FormulaCommands } from '../lib/api'
import { copyToClipboard } from '../lib/clipboard'
import { BeakerIcon, CheckIcon, CopyIcon } from './Icons'

interface Props {
  /** An installed formula. */
  name: string
  /** Opens Try it for one of its commands. */
  onTry: (command: string) => void
}

function CommandRow({
  name,
  c,
  service,
  onTry,
}: {
  name: string
  c: FormulaCommand
  service: boolean
  onTry: () => void
}) {
  const { t } = useTranslation()
  const { notify } = useJobs()
  const copied = useSignal(false)
  const opening = useSignal(false)

  async function copy() {
    if (await copyToClipboard(c.line)) {
      copied.value = true
      setTimeout(() => (copied.value = false), 2000)
    }
  }

  async function typeInTerminal() {
    opening.value = true
    try {
      await api.openCommandInTerminal(name, c.name)
    } catch (e) {
      notify('error', t('packageDetail.commandsTerminalError', { error: String(e) }))
    } finally {
      opening.value = false
    }
  }

  return (
    <li className="flex flex-wrap items-center gap-2 py-1.5">
      <div className="min-w-0 flex-1">
        <code className="font-mono text-xs break-all select-all">{c.line}</code>
        {!c.onPath && c.line !== c.name && (
          <div className="text-xs text-base-content/60">{t('packageDetail.commandsNotOnPath')}</div>
        )}
      </div>
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          className="btn btn-xs"
          aria-label={t('packageDetail.commandsCopyLabel', { name: c.name })}
          onClick={() => void copy()}
        >
          {copied.value ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
          <span aria-live="polite">{copied.value ? t('setup.copied') : t('setup.copy')}</span>
        </button>
        {!service && (
          <>
            <button
              type="button"
              className="btn btn-xs"
              disabled={opening.value}
              aria-label={`${t('packageDetail.commandsTerminal')}: ${c.name}`}
              title={t('packageDetail.commandsTyped')}
              onClick={() => void typeInTerminal()}
            >
              {t('packageDetail.commandsTerminal')}
            </button>
            <button
              type="button"
              className="btn btn-xs"
              aria-label={`${t('tryTool.tryIt')}: ${c.name}`}
              onClick={onTry}
            >
              <BeakerIcon className="size-3.5" /> {t('tryTool.tryIt')}
            </button>
          </>
        )}
      </div>
    </li>
  )
}

/** Some formulae put dozens of helper scripts in bin, so only a few show until asked. */
export const COMMANDS_SHOWN = 6

/** The command named like the formula first, then the rest in the order they came. */
export function inShowOrder(commands: FormulaCommand[], formula: string): FormulaCommand[] {
  const bare = formula.slice(formula.lastIndexOf('/') + 1)
  const own = (c: FormulaCommand) => c.name === bare || c.name === bare.replace(/@.*$/, '')
  return [...commands.filter(own), ...commands.filter((c) => !own(c))]
}

/**
 * The commands an installed formula put in its bin, each with Copy, Type in
 * Terminal (the command is typed, never run) and Try it. Shows nothing for a
 * formula that installs no commands, such as a library.
 */
export default function FormulaCommandsPanel({ name, onTry }: Props) {
  const { t } = useTranslation()
  const found = useSignal<FormulaCommands | null>(null)
  const all = useSignal(false)

  useSignalEffect(() => {
    let current = true
    untracked(() => {
      api
        .formulaCommands(name)
        .then((c) => current && (found.value = c))
        .catch(() => {})
    })
    return () => {
      current = false
    }
  })

  const info = found.value
  if (!info || info.commands.length === 0) return null
  const ordered = inShowOrder(info.commands, name)
  const shown = all.value ? ordered : ordered.slice(0, COMMANDS_SHOWN)
  return (
    <div data-testid="formula-commands" data-guide="detail-commands">
      <div className="font-medium text-xs uppercase text-base-content/50 mb-1">{t('packageDetail.commandsTitle')}</div>
      <ul className="divide-y divide-base-300/60">
        {shown.map((c) => (
          <CommandRow key={c.name} name={name} c={c} service={info.isService} onTry={() => onTry(c.name)} />
        ))}
      </ul>
      {ordered.length > COMMANDS_SHOWN && (
        <button type="button" className="btn btn-xs btn-ghost mt-1" onClick={() => (all.value = !all.value)}>
          {all.value
            ? t('packageDetail.commandsShowFewer')
            : t('packageDetail.commandsShowAll', { count: ordered.length })}
        </button>
      )}
      {info.kegOnly && <p className="text-base-content/60 text-xs mt-1">{t('packageDetail.commandsKegOnly')}</p>}
      {info.isService ? (
        <p className="text-base-content/60 text-xs mt-1">{t('packageDetail.commandsService')}</p>
      ) : (
        <p className="text-base-content/60 text-xs mt-1">{t('packageDetail.commandsTyped')}</p>
      )}
    </div>
  )
}
