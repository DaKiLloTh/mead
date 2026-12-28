import { useTranslation } from 'react-i18next'
import { useJobs } from '../context/JobsContext'
import { consoleHeightSignal } from '../context/ConsoleHeightSignal'
import { chatEnabledSignal, panelOpenSignal } from '../context/AssistantChatSignal'
import { projectSetupSignal } from '../context/ProjectSetupSignal'
import { explainText } from '../lib/failExplain'
import { XIcon } from './Icons'
import CommandText from './CommandText'

/** How many toasts show at once. The rest wait their turn, newest first. */
export const MAX_VISIBLE_TOASTS = 3

export default function Toasts() {
  const { t } = useTranslation()
  const { toasts, dismissToast, pauseToast, resumeToast } = useJobs()

  // The measured height of the job console (see JobConsole), so a toast sits
  // above it instead of covering its close button.
  const lift = consoleHeightSignal.value

  // The Meadow panel is 24rem wide down the right edge (see App), so the
  // stack moves left of it instead of covering its composer.
  const panelShown = panelOpenSignal.value && (chatEnabledSignal.value || projectSetupSignal.value !== null)

  // Newest on top. The stack is anchored to the bottom, so a new toast
  // appears above the older ones and nothing already on screen moves.
  const newestFirst = [...toasts].reverse()
  const shown = newestFirst.slice(0, MAX_VISIBLE_TOASTS)
  const hidden = newestFirst.length - shown.length

  return (
    <div
      className="toast toast-end toast-bottom z-50 p-4"
      style={{
        bottom: `${lift}px`,
        insetInlineEnd: panelShown ? '24rem' : '0px',
        maxWidth: `max(16rem, min(26rem, calc(100vw - ${panelShown ? '24rem' : '0rem'})))`,
      }}
      role="region"
      aria-label={t('toasts.label')}
    >
      {shown.map((toast) => (
        <div
          key={toast.id}
          role={toast.type === 'error' ? 'alert' : 'status'}
          className={`alert toast-card bg-surface-hi text-base-content border border-base-300 border-l-4 shadow-card ${toast.type === 'success' ? 'border-l-success' : toast.type === 'error' ? 'border-l-error' : 'border-l-primary'}`}
          onMouseEnter={() => pauseToast(toast.id)}
          onMouseLeave={() => resumeToast(toast.id)}
          onFocusIn={() => pauseToast(toast.id)}
          onFocusOut={() => resumeToast(toast.id)}
        >
          <span className="min-w-0">
            <CommandText text={toast.message} />
            {toast.explanation && (
              <span className="block text-xs text-base-content/80 mt-0.5" data-testid="toast-explanation">
                {explainText(t, toast.explanation).summary}
              </span>
            )}
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-xs btn-circle"
            aria-label={t('common.dismiss')}
            onClick={() => dismissToast(toast.id)}
          >
            <XIcon className="size-4" />
          </button>
        </div>
      ))}
      {hidden > 0 && (
        <p className="self-end rounded-full bg-surface-hi border border-base-300 px-2 py-0.5 text-xs text-base-content/80">
          {t('toasts.more', { count: hidden })}
        </p>
      )}
    </div>
  )
}
