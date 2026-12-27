import { useJobs } from '../context/JobsContext'

// Height of the job console (see JobConsole), so a toast sits above it
// instead of covering its close button.
const CONSOLE_OPEN = 280
const CONSOLE_CLOSED = 40

export default function Toasts() {
  const { toasts, dismissToast, jobs, consoleOpen } = useJobs()

  const lift = jobs.length === 0 ? 0 : consoleOpen ? CONSOLE_OPEN : CONSOLE_CLOSED

  return (
    <div className="toast toast-end toast-bottom z-50" style={{ bottom: `${lift}px` }} role="status" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.type === 'error' ? 'alert' : undefined}
          className={`alert ${t.type === 'success' ? 'alert-success' : t.type === 'error' ? 'alert-error' : 'alert-info'} shadow-lg cursor-pointer`}
          onClick={() => dismissToast(t.id)}
        >
          <span>{t.message}</span>
        </div>
      ))}
    </div>
  )
}
