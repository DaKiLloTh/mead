import { untracked, useSignalEffect } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { loadSetup, setupErrorSignal, setupLoadingSignal, setupReportSignal } from '../context/SetupSignal'
import type { SetupReport } from '../lib/api'
import ErrorAlert from './ErrorAlert'
import SetupCheckCard, { PassedRow } from './SetupCheckCard'

/** The checks that need a look, as cards, and the rest as a short list of ticks. */
export function SetupFindings({ report }: { report: SetupReport }) {
  const { t } = useTranslation()
  const attention = report.checks.filter((c) => c.status === 'warning' || c.status === 'problem' || c.status === 'info')
  const rest = report.checks.filter((c) => !attention.includes(c))
  return (
    <div className="space-y-3">
      {attention.length === 0 && (
        <p role="status" className="text-sm font-medium">
          {t('setup.allFine')}
        </p>
      )}
      {attention.length > 0 && (
        <ul className="space-y-3">
          {attention.map((c) => (
            <SetupCheckCard key={c.id} check={c} report={report} />
          ))}
        </ul>
      )}
      {rest.length > 0 && (
        <details className="rounded-box border border-base-300 bg-floor">
          <summary className="cursor-pointer p-3 text-sm font-medium">
            {t('setup.passed', { count: rest.length })}
          </summary>
          <ul className="px-3 pb-3 space-y-2">
            {rest.map((c) => (
              <PassedRow key={c.id} check={c} report={report} />
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

/**
 * Maintenance > Doctor's "Setup checks": how Homebrew is set up on this Mac,
 * the account, the prefix, the PATH and the shell. It only reads. Fixes are
 * commands to copy and run in Terminal.
 */
export default function SetupChecks() {
  const { t } = useTranslation()
  useSignalEffect(() => untracked(() => void loadSetup()))
  const report = setupReportSignal.value
  const loading = setupLoadingSignal.value
  const error = setupErrorSignal.value
  return (
    <section
      aria-labelledby="setup-checks-title"
      data-guide="maintenance-setup-checks"
      className="rounded-box border border-base-300 bg-base-200 shadow-card p-4 space-y-3"
    >
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <h2 id="setup-checks-title" className="font-semibold">
            {t('setup.title')}
          </h2>
          <p className="text-sm text-base-content/70">{t('setup.intro')}</p>
        </div>
        <button type="button" className="btn btn-sm shrink-0" disabled={loading} onClick={() => void loadSetup()}>
          {loading ? t('setup.checking') : t('setup.checkAgain')}
        </button>
      </div>
      {error && <ErrorAlert title={t('setup.errorTitle')} message={error} className="text-sm" bee={false} />}
      {!report && loading && (
        <p role="status" className="text-sm text-base-content/70">
          {t('setup.checking')}
        </p>
      )}
      {report && <SetupFindings report={report} />}
    </section>
  )
}
