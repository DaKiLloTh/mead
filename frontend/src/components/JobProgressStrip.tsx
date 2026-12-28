import { useSignal, useSignalEffect } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { progressParts, type JobProgress } from '../lib/jobProgress'

interface Props {
  progress: JobProgress | undefined
  /** When the job started, in ms since the epoch, for the elapsed time. */
  startedAt: number
}

/**
 * One line for a running job: the step, the package, "3 of 12" in an upgrade of several, the download
 * percent and speed when brew printed them, and the time so far. Without a percentage the bar is
 * indeterminate. It shows nothing for output mead doesn't understand, so a brew format change leaves
 * only the log, as before. Display only.
 */
export default function JobProgressStrip({ progress, startedAt }: Props) {
  const { t } = useTranslation()
  // The clock starts at the first tick, so a render itself reads no time, and the elapsed part waits for it.
  const now = useSignal<number | null>(null)
  useSignalEffect(() => {
    now.value = Date.now()
    const timer = setInterval(() => (now.value = Date.now()), 1000)
    return () => clearInterval(timer)
  })
  const parts = progressParts(t, progress, now.value === null ? undefined : now.value - startedAt)
  if (parts.length === 0 || !progress) return null
  const known = progress.percent >= 0
  return (
    <div
      role="group"
      aria-label={t('jobProgress.label')}
      data-step={progress.step}
      className="flex items-center gap-3 px-3 py-1.5 border-b border-base-300 text-xs"
    >
      <span className="truncate min-w-0 shrink" data-testid="progress-text">
        {parts.join(' \u00b7 ')}
      </span>
      {known ? (
        <progress
          className="progress progress-primary w-40 shrink-0"
          value={progress.percent}
          max={100}
          aria-label={t('jobProgress.label')}
        />
      ) : (
        <progress className="progress progress-primary w-40 shrink-0" aria-label={t('jobProgress.label')} />
      )}
    </div>
  )
}
