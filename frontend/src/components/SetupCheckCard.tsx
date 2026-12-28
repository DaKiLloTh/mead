import { useTranslation } from 'react-i18next'
import type { SetupCheck, SetupReport } from '../lib/api'
import { AlertIcon, CheckIcon } from './Icons'
import CopyCommand from './CopyCommand'
import AskMeadowButton from './AskMeadowButton'

const tone: Record<string, string> = {
  problem: 'border-l-error',
  warning: 'border-l-warning',
  info: 'border-l-info',
}

/** Names and paths in the text are the same in every language. */
function explainKey(c: SetupCheck): string {
  if (c.status === 'ok') return `setup.checks.${c.id}.ok`
  return `setup.checks.${c.id}.${c.reason || 'explain'}`
}

export function useCheckText() {
  const { t } = useTranslation()
  return (c: SetupCheck, r: SetupReport) =>
    t(explainKey(c), {
      path: r.brew,
      prefix: r.prefix,
      std: c.items[1] ?? '',
      user: r.user,
      count: c.items.length,
      file: c.items[0] ?? '',
      defaultValue: '',
    })
}

/** What Meadow is told about a check: the finding in plain words, and what it is about. */
function askDetail(c: SetupCheck, explanation: string): string {
  const things = [...c.items, ...c.shadows.map((s) => `${s.dir} (${s.source}): ${s.names.join(', ')}`)]
  return `Setup check ${c.id} (${c.status}${c.reason ? `, ${c.reason}` : ''}): ${explanation}\n${things.join('\n')}`.slice(
    0,
    1200
  )
}

/** The status as words, so it never rests on colour alone. */
export function StatusLabel({ status }: { status: string }) {
  const { t } = useTranslation()
  return <span className="badge badge-sm badge-ghost whitespace-nowrap">{t(`setup.status.${status}`)}</span>
}

/**
 * One setup check that needs a look: what it found, what it means in plain
 * words, and commands to run by hand. Nothing here runs a command.
 */
export default function SetupCheckCard({ check, report }: { check: SetupCheck; report: SetupReport }) {
  const { t } = useTranslation()
  const text = useCheckText()
  const showItems = check.items.length > 0 && check.id !== 'prefix' && check.id !== 'admin' && check.id !== 'shell'
  return (
    <li
      className={`rounded-box border border-base-300 border-l-4 ${tone[check.status] ?? 'border-l-base-300'} bg-base-200 p-4 space-y-3 shadow-card`}
    >
      <div className="flex items-start gap-2">
        <AlertIcon className="size-4 mt-0.5 shrink-0 text-(--text-primary)" />
        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold">{t(`setup.checks.${check.id}.title`)}</h3>
            <StatusLabel status={check.status} />
          </div>
          <p className="text-sm whitespace-pre-line">{text(check, report)}</p>
        </div>
        <AskMeadowButton
          item={{ label: t('assistant.attachSetup'), detail: askDetail(check, text(check, report)) }}
          question={t('assistant.askSetup')}
        />
      </div>
      {showItems && (
        <ul className="flex flex-wrap gap-1.5 max-h-32 overflow-auto">
          {check.items.map((item) => (
            <li key={item} className="badge badge-ghost font-mono text-xs h-auto py-1 break-all">
              {item}
            </li>
          ))}
        </ul>
      )}
      {check.shadows.length > 0 && (
        <ul className="space-y-2">
          {check.shadows.map((s) => (
            <li key={s.dir} className="rounded-box border border-base-300 bg-floor p-3 space-y-1.5">
              <p className="text-sm font-medium">
                {t(`setup.source.${s.source}`, { defaultValue: t('setup.source.other') })}{' '}
                <span className="badge badge-sm badge-ghost">{t('setup.shadowCount', { count: s.total })}</span>
              </p>
              <p className="text-xs font-mono break-all text-base-content/70">{s.dir}</p>
              {s.fromProfile && <p className="text-xs text-base-content/70">{t('setup.fromProfile')}</p>}
              {s.source === 'system' && <p className="text-xs text-base-content/70">{t('setup.systemNote')}</p>}
              <ul className="flex flex-wrap gap-1.5">
                {s.names.map((n, i) => (
                  <li
                    key={n}
                    className="badge badge-ghost font-mono text-xs"
                    title={t('setup.fromFormula', { formula: s.formulae[i] })}
                  >
                    {n}
                  </li>
                ))}
              </ul>
              {s.total > s.names.length && (
                <p className="text-xs text-base-content/60">
                  {t('setup.andMore', { count: s.total - s.names.length })}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {check.commands.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-medium">{t('setup.runInTerminal')}</p>
          {check.commands.map((c) => (
            <CopyCommand key={c.kind} label={t(`setup.cmd.${c.kind}`)} text={c.text} />
          ))}
        </div>
      )}
    </li>
  )
}

/** A check with nothing to do: one line, with a tick. */
export function PassedRow({ check, report }: { check: SetupCheck; report: SetupReport }) {
  const { t } = useTranslation()
  const text = useCheckText()
  const skipped = check.status === 'skipped'
  const detail = skipped
    ? t(`setup.checks.${check.id}.${check.reason || 'skipped'}`, { defaultValue: t('setup.skipped') })
    : text(check, report)
  return (
    <li className="flex items-start gap-2 text-sm">
      {skipped ? (
        <span aria-hidden="true" className="size-4 shrink-0 text-center text-base-content/50">
          –
        </span>
      ) : (
        <CheckIcon className="size-4 mt-0.5 shrink-0 text-success" />
      )}
      <span className="min-w-0">
        <span className="font-medium">{t(`setup.checks.${check.id}.title`)}</span>
        <span className="sr-only"> ({t(`setup.status.${check.status}`)})</span>
        {detail && <span className="text-base-content/70"> {detail}</span>}
      </span>
    </li>
  )
}
