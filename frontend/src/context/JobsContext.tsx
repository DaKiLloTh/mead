import { signal } from '@preact/signals'
import { Events } from '@wailsio/runtime'
import { api } from '../lib/api'
import i18n from '../i18n'
import { thisWindow } from '../lib/thisWindow'
import { JobTracker, type JobState, type JobLine } from './jobTracker'
import { readExplanation, type FailExplanation } from '../lib/failExplain'

export type { JobState, JobLine }

export interface Toast {
  id: string
  type: 'success' | 'error' | 'info'
  message: string
  /** Why the job failed, in plain words, once the backend has read its output. */
  explanation?: FailExplanation
  /** The job this toast is about, so its explanation can be added later. */
  jobId?: string
}

// Module-level signal store for jobs, toasts and the job console. The file
// keeps its old name so .storybook/main.ts can keep aliasing it to the
// inert mock in .storybook/mocks/JobsContext.tsx.
export const jobsSignal = signal<JobState[]>([])
export const toastsSignal = signal<Toast[]>([])
export const consoleOpenSignal = signal(false)
export const selectedJobIdSignal = signal<string | null>(null)

const TOAST_MS = 5000
const toastTimers = new Map<string, ReturnType<typeof setTimeout>>()

function dismissToast(id: string) {
  clearTimeout(toastTimers.get(id))
  toastTimers.delete(id)
  toastsSignal.value = toastsSignal.value.filter((x) => x.id !== id)
}

/** Success and info toasts go after a few seconds. Errors stay until dismissed. */
function startToastTimer(id: string) {
  clearTimeout(toastTimers.get(id))
  const toast = toastsSignal.peek().find((x) => x.id === id)
  if (!toast || toast.type === 'error') return
  toastTimers.set(
    id,
    setTimeout(() => dismissToast(id), TOAST_MS)
  )
}

/** Hovering or focusing a toast holds it on screen (WCAG 2.2.1). */
function pauseToast(id: string) {
  clearTimeout(toastTimers.get(id))
  toastTimers.delete(id)
}

function pushToast(type: Toast['type'], message: string, jobId?: string) {
  const id = Math.random().toString(36).slice(2)
  toastsSignal.value = [...toastsSignal.value, { id, type, message, jobId }]
  startToastTimer(id)
}

function showJob(id: string) {
  selectedJobIdSignal.value = id
  consoleOpenSignal.value = true
}

/** Shows a macOS notification, if mead isn't in front. Only the main window does, so there's one. */
function notifyJobDone(job: JobState) {
  if (thisWindow.kind !== 'main') return
  const body = i18n.t(job.status === 'success' ? 'jobConsole.notifyDone' : 'jobConsole.notifyFailed')
  api.notifyJobDone(job.id, job.title, body).catch((e) => {
    console.error('Failed to show a notification:', e)
  })
}

// The tracker owns the authoritative, synchronously-updated job list and
// resolver bookkeeping (see jobTracker.ts for why this must live outside
// rendered state to avoid the job:done-vs-RPC-promise race). jobsSignal is
// just a mirror of it, for rendering.
const tracker = new JobTracker({
  ownJobsOnly: thisWindow.kind !== 'main',
  onJobsChange: (next) => (jobsSignal.value = next),
  onNotify: (type, message, jobId) => pushToast(type, message, jobId),
  describeResult: (title, success, error) =>
    success
      ? i18n.t('toasts.jobDone', { title })
      : error
        ? i18n.t('toasts.jobFailedWith', { title, error })
        : i18n.t('toasts.jobFailed', { title }),
  onJobStarted: showJob,
  onJobDone: notifyJobDone,
})

let eventsStarted = false

/** Subscribes the tracker to the backend's job events, once. Called from App on mount. */
export function startJobEvents() {
  if (eventsStarted) return
  eventsStarted = true
  Events.On('job:start', (event) => tracker.handleStart(event.data))
  Events.On('job:output', (event) => tracker.handleOutput(event.data))
  Events.On('job:queue', (event) => tracker.handleQueue(event.data))
  Events.On('job:waiting', (event) => tracker.handleWaiting(event.data))
  Events.On('job:progress', (event) => tracker.handleProgress(event.data))
  Events.On('job:done', (event) => {
    tracker.handleDone(event.data)
    if (!event.data.success && !event.data.cancelled) void loadExplanation(event.data.id)
  })
  // The user clicked a job's notification.
  Events.On('job:show', (event) => {
    if (jobsSignal.value.some((j) => j.id === event.data)) showJob(event.data)
  })
}

/** Asks the backend what went wrong with a failed job. Nothing to show for a failure it doesn't know. */
async function loadExplanation(id: string) {
  try {
    const explanation = readExplanation(await api.explainJob(id))
    if (!explanation) return
    tracker.setExplanation(id, explanation)
    toastsSignal.value = toastsSignal.value.map((x) => (x.jobId === id ? { ...x, explanation } : x))
  } catch (e) {
    console.error('Failed to explain a job:', e)
  }
}

function runAction(action: () => Promise<string>): Promise<JobState> {
  return tracker.runAction(action)
}

function cancelJob(id: string) {
  void api.cancelJob(id)
}

function runJobNext(id: string) {
  void api.runJobNext(id)
}

function clearFinishedJobs() {
  tracker.clearFinished()
  selectedJobIdSignal.value = null
}

export function useJobs() {
  const jobs = jobsSignal.value
  return {
    jobs,
    activeCount: jobs.filter((j) => j.status === 'running').length,
    queuedCount: jobs.filter((j) => j.status === 'queued').length,
    toasts: toastsSignal.value,
    dismissToast,
    pauseToast,
    resumeToast: startToastTimer,
    runAction,
    notify: pushToast,
    consoleOpen: consoleOpenSignal.value,
    setConsoleOpen: (open: boolean) => (consoleOpenSignal.value = open),
    selectedJobId: selectedJobIdSignal.value,
    setSelectedJobId: (id: string | null) => (selectedJobIdSignal.value = id),
    cancelJob,
    runJobNext,
    clearFinishedJobs,
  }
}
