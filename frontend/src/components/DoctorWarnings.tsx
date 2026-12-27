import { useTranslation } from 'react-i18next'
import type { DoctorWarning } from '../lib/api'

/** brew doctor's warnings as cards: what each means, a fix button where one is safe, and Homebrew's own text. */
export default function DoctorWarnings({
  warnings,
  busy,
  onFix,
}: {
  warnings: DoctorWarning[]
  busy: boolean
  onFix: (w: DoctorWarning) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="space-y-3">
      <p className="text-sm font-medium">{t('doctor.warnings', { count: warnings.length })}</p>
      <ul className="space-y-3">
        {warnings.map((w, i) => {
          const explanation = w.check ? t(`doctor.explain.${w.check}`, { defaultValue: '' }) : ''
          return (
            <li key={i} className="rounded-box border border-base-300 bg-base-200 p-4 space-y-2">
              <p className="text-sm">{explanation || t('doctor.noExplanation')}</p>
              <details className="text-sm">
                <summary className="cursor-pointer text-base-content/70">{t('doctor.homebrewSays')}</summary>
                <pre className="mt-2 text-xs whitespace-pre-wrap break-words bg-base-200 rounded-box p-3 max-h-64 overflow-auto">
                  {w.text}
                </pre>
              </details>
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
