import { useTranslation } from 'react-i18next'
import { useJobs } from '../context/JobsContext'
import { consoleHeightSignal } from '../context/ConsoleHeightSignal'
import { XIcon } from './Icons'

export default function Toasts() {
  const { t } = useTranslation()
  const { toasts, dismissToast, pauseToast, resumeToast } = useJobs()

  // The measured height of the job console (see JobConsole), so a toast sits
  // above it instead of covering its close button.
  const lift = consoleHeightSignal.value

  return (
    <div
      className="toast toast-end toast-bottom z-50 max-w-[min(26rem,calc(100vw-2rem))]"
      style={{ bottom: `${lift}px` }}
      role="status"
      aria-live="polite"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role={toast.type === 'error' ? 'alert' : undefined}
          className={`alert bg-surface-hi text-base-content border border-base-300 border-l-4 shadow-card ${toast.type === 'success' ? 'border-l-success' : toast.type === 'error' ? 'border-l-error' : 'border-l-primary'}`}
          onMouseEnter={() => pauseToast(toast.id)}
          onMouseLeave={() => resumeToast(toast.id)}
          onFocusIn={() => pauseToast(toast.id)}
          onFocusOut={() => resumeToast(toast.id)}
        >
          <span>{toast.message}</span>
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
    </div>
  )
}
