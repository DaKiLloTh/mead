import { signal } from '@preact/signals'
import { Events } from '@wailsio/runtime'
import { api } from '../lib/api'
import i18n from '../i18n'
import { thisWindow } from '../lib/thisWindow'
import { JobTracker, type JobState, type JobLine } from './jobTracker'

export type { JobState, JobLine }

export interface Toast {
  id: string
  type: 'success' | 'error' | 'info'
  message: string
}

// Module-level signal store for jobs, toasts and the job console. The file
// keeps its old name so .storybook/main.ts can keep aliasing it to the
// inert mock in .storybook/mocks/JobsContext.tsx.
export const jobsSignal = signal<JobState[]>([])
export const toastsSignal = signal<Toast[]>([])
export const consoleOpenSignal = signal(false)
export const selectedJobIdSignal = signal<string | null>(null)

function dismissToast(id: string) {
  toastsSignal.value = toastsSignal.value.filter((x) => x.id !== id)
}

function pushToast(type: Toast['type'], message: string) {
  const id = Math.random().toString(36).slice(2)
  toastsSignal.value = [...toastsSignal.value, { id, type, message }]
  setTimeout(() => dismissToast(id), 5000)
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
  onNotify: (type, message) => pushToast(type, message),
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
  Events.On('job:done', (event) => tracker.handleDone(event.data))
  // The user clicked a job's notification.
  Events.On('job:show', (event) => {
    if (jobsSignal.value.some((j) => j.id === event.data)) showJob(event.data)
  })
}

function runAction(action: () => Promise<string>): Promise<JobState> {
  return tracker.runAction(action)
}

function cancelJob(id: string) {
  void api.cancelJob(id)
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
    toasts: toastsSignal.value,
    dismissToast,
    runAction,
    notify: pushToast,
    consoleOpen: consoleOpenSignal.value,
    setConsoleOpen: (open: boolean) => (consoleOpenSignal.value = open),
    selectedJobId: selectedJobIdSignal.value,
    setSelectedJobId: (id: string | null) => (selectedJobIdSignal.value = id),
    cancelJob,
    clearFinishedJobs,
  }
}
