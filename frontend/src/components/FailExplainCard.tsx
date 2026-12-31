import { useTranslation } from 'react-i18next'
import { explainText, privacyUrl, type FailExplanation } from '../lib/failExplain'
import { formatBytes } from '../lib/format'
import { requestView } from '../context/NavigationSignal'
import { showSetting } from '../context/SettingsSignal'
import CopyCommand from './CopyCommand'
import ExternalLink from './ExternalLink'
import { AlertIcon, ExternalLinkIcon, RefreshIcon } from './Icons'

interface Props {
  explanation: FailExplanation
  /** Starts the failed job again. Given only when the job can be re-queued, so the button hides otherwise. */
  onRetry?: () => void
}

/**
 * "What went wrong" for a failed job: a plain sentence, the likely cause and a next step the user
 * chooses. Nothing here runs by itself: a command is only shown to copy into Terminal, a link only
 * opens System Settings or a mead view, and Retry goes back through the confirm.
 */
export default function FailExplainCard({ explanation: x, onRetry }: Props) {
  const { t } = useTranslation()
  const text = explainText(t, x)
  const app = x.params?.app
  const wait = x.params?.wait
  return (
    <section
      aria-label={t('failExplain.heading')}
      data-kind={x.kind}
      className="alert alert-error alert-soft text-xs items-start py-2 px-3"
    >
      <AlertIcon className="size-4 shrink-0" />
      <div className="space-y-1.5 min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-medium text-sm">{t('failExplain.heading')}</h3>
          {(x.action || (x.retry && onRetry)) && (
            <div className="flex flex-wrap gap-2">
              {x.action === 'openPrivacy' && (
                <ExternalLink href={privacyUrl} className="btn btn-xs btn-primary">
                  <ExternalLinkIcon className="size-3.5" aria-hidden="true" />
                  {t('failExplain.openPrivacy')}
                </ExternalLink>
              )}
              {x.action === 'openMaintenance' && (
                <button type="button" className="btn btn-xs btn-primary" onClick={() => requestView('maintenance')}>
                  {t('failExplain.openMaintenance')}
                </button>
              )}
              {x.action === 'openGitHubToken' && (
                <button
                  type="button"
                  className="btn btn-xs btn-primary"
                  onClick={() => showSetting('settings-github-token')}
                >
                  {t('failExplain.openGitHubToken')}
                </button>
              )}
              {x.action === 'openTrust' && (
                <button type="button" className="btn btn-xs btn-primary" onClick={() => requestView('security')}>
                  {t('failExplain.openTrust')}
                </button>
              )}
              {x.retry && onRetry && (
                <button type="button" className="btn btn-xs" onClick={onRetry}>
                  <RefreshIcon className="size-3.5" aria-hidden="true" />
                  {t('failExplain.retry')}
                </button>
              )}
            </div>
          )}
        </div>
        <p className="font-medium">{text.summary}</p>
        <p>
          <span className="font-medium">{t('failExplain.causeLabel')}: </span>
          {text.cause}
        </p>
        <p>
          <span className="font-medium">{t('failExplain.stepLabel')}: </span>
          {text.step}
        </p>
        {(app || wait || x.freeBytes) && (
          <ul className="space-y-0.5 text-base-content/80">
            {app && <li className="break-all">{t('failExplain.appDetail', { app })}</li>}
            {wait && <li>{t('failExplain.waitDetail', { wait })}</li>}
            {x.freeBytes ? <li>{t('failExplain.freeSpace', { size: formatBytes(x.freeBytes) })}</li> : null}
          </ul>
        )}
        {x.command && (
          // The label takes the card's own colour, which is the one that reads on its tinted fill.
          <div className="[&_p]:text-current">
            <CopyCommand label={t('failExplain.commandLabel')} text={x.command} />
          </div>
        )}
      </div>
    </section>
  )
}
