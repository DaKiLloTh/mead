import { useTranslation } from 'react-i18next'
import type { Deprecation } from '../lib/api'
import { describe } from '../lib/deprecation'
import { AlertIcon } from './Icons'

interface CardProps {
  deprecation: Deprecation
  /** Whether the package is installed here, which decides what the button says. */
  installed: boolean
  busy?: boolean
  onOpenReplacement: () => void
  onSwitch: () => void
}

/** Why Homebrew deprecated or disabled a package, since when, and what replaces it. */
export default function DeprecationCard({ deprecation: d, installed, busy, onOpenReplacement, onSwitch }: CardProps) {
  const { t, i18n } = useTranslation()
  const line = describe(d, t, i18n.resolvedLanguage)
  const disabled = line.status === 'disabled'
  return (
    <div
      role="status"
      aria-label={t(disabled ? 'deprecation.titleDisabled' : 'deprecation.titleDeprecated')}
      className={`alert ${disabled ? 'alert-error' : 'alert-warning'} alert-soft text-xs items-start`}
    >
      <AlertIcon className="size-4 shrink-0" />
      <div className="space-y-1 min-w-0">
        <div className="font-medium text-sm">
          {t(disabled ? 'deprecation.titleDisabled' : 'deprecation.titleDeprecated')}
        </div>
        {line.reason && <p>{t('deprecation.reasonLine', { reason: line.reason })}</p>}
        <ul className="space-y-0.5">
          {line.deprecatedOn && <li>{t('deprecation.deprecatedOn', { date: line.deprecatedOn })}</li>}
          {line.disableOn && (
            <li>{t(disabled ? 'deprecation.disabledOn' : 'deprecation.willDisableOn', { date: line.disableOn })}</li>
          )}
        </ul>
        {d.replacement ? (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span>
              {t('deprecation.replacementLabel')}{' '}
              <button type="button" className="link font-mono cursor-pointer" onClick={onOpenReplacement}>
                {d.replacement}
              </button>
            </span>
            <button type="button" className="btn btn-xs btn-primary" disabled={busy} onClick={onSwitch}>
              {t(installed ? 'deprecation.switchTo' : 'deprecation.installReplacement', { name: d.replacement })}
            </button>
          </div>
        ) : (
          <p>{t('deprecation.noReplacement')}</p>
        )}
      </div>
    </div>
  )
}

/** One line for a table row: the status, the reason and the replacement. */
export function DeprecationNotice({ deprecation: d }: { deprecation: Deprecation }) {
  const { t, i18n } = useTranslation()
  const line = describe(d, t, i18n.resolvedLanguage)
  const disabled = line.status === 'disabled'
  const text = [
    line.reason
      ? t(disabled ? 'deprecation.noticeDisabled' : 'deprecation.noticeDeprecated', { reason: line.reason })
      : t(disabled ? 'deprecation.titleDisabled' : 'deprecation.titleDeprecated'),
    d.replacement ? t('deprecation.noticeUse', { name: d.replacement }) : '',
  ]
    .filter(Boolean)
    .join(' ')
  // The tooltip adds the day Homebrew will disable it, which a row has no room for.
  const full = line.disableScheduled ? `${text} ${t('deprecation.willDisableOn', { date: line.disableOn })}` : text
  return (
    <div
      className={`text-xs flex items-start gap-1 min-w-0 ${disabled ? 'text-error' : 'text-warning'}`}
      title={full}
      data-testid="deprecation-notice"
    >
      <AlertIcon className="size-3 mt-0.5 shrink-0" />
      <span className="truncate">{text}</span>
    </div>
  )
}
