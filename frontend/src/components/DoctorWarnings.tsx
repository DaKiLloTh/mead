import { useTranslation } from 'react-i18next'
import type { DoctorWarning } from '../lib/api'
import { AlertIcon } from './Icons'
import AskMeadowButton from './AskMeadowButton'

/** brew doctor's warnings as cards: what each means, a fix button where one is safe, and Homebrew's own text. */
export default function DoctorWarnings({
  warnings,
  busy,
  onFix,
  showCount = true,
}: {
  warnings: DoctorWarning[]
  busy: boolean
  onFix: (w: DoctorWarning) => void
  /** The headline count; leave it out when the page already shows it. */
  showCount?: boolean
}) {
  const { t } = useTranslation()
  return (
    <div className="space-y-3">
      {showCount && <p className="text-sm font-medium">{t('doctor.warnings', { count: warnings.length })}</p>}
      <ul className="space-y-3">
        {warnings.map((w, i) => {
          const explanation = w.check ? t(`doctor.explain.${w.check}`, { defaultValue: '' }) : ''
          return (
            <li
              key={i}
              className="rounded-box border border-base-300 border-l-4 border-l-warning bg-base-200 p-4 space-y-2 shadow-card"
            >
              <div className="flex items-start gap-2">
                <AlertIcon className="size-4 mt-0.5 shrink-0 text-(--text-primary)" />
                <p className="text-sm">{explanation || t('doctor.noExplanation')}</p>
              </div>
              <details className="text-sm">
                <summary className="cursor-pointer text-base-content/70">{t('doctor.homebrewSays')}</summary>
                <pre className="mt-2 text-xs whitespace-pre-wrap break-words bg-floor rounded-box p-3 max-h-64 overflow-auto">
                  {w.text}
                </pre>
              </details>
              <AskMeadowButton
                item={{ label: t('assistant.attachDoctor'), detail: `brew doctor warning:\n${w.text.slice(0, 1200)}` }}
                question={t('assistant.askDoctor')}
              />
              {w.fix && (
                <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => onFix(w)}>
                  {t('doctor.fix')}
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
