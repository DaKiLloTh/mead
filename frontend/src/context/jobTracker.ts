// Framework-independent job-tracking core, extracted from JobsContext so the
// resolver/race logic can be unit tested without rendering a component.
//
// Why this exists: `runAction()` calls a Wails-bound RPC (`action()`) that
// kicks off a background job and returns the job's id once the RPC promise
// resolves. Some Go-side handlers finish (and emit `job:start` + `job:done`)
// *synchronously*, before that RPC promise itself resolves in JS — e.g. a
// cancelled file picker, or a fast validation failure. If the code that
// observes job completion only starts watching for `job:done` after the RPC
// promise resolves, it can miss a `job:done` that already fired, and hang
// forever.
//
// The fix here: `this.jobs` is a plain field mutated synchronously, in-line,
// by the `handleStart`/`handleOutput`/`handleDone` event handlers — it does
// not depend on Preact's render/commit cycle to become visible. So by the
// time `runAction()`'s `await action()` resumes, `this.jobs` already
// reflects any `job:done` that raced ahead of it, and `runAction` can detect
// the already-terminal job and resolve immediately instead of registering a
// resolver that will never be invoked.

import type { FailExplanation } from '../lib/failExplain'
import type { JobProgress } from '../lib/jobProgress'

export type { FailExplanation, JobProgress }

export interface JobLine {
  stream: 'stdout' | 'stderr'
  text: string
}

export interface JobState {
  id: string
  title: string
  lines: JobLine[]
  status: 'queued' | 'running' | 'success' | 'error' | 'cancelled'
  exitCode?: number
  error?: string
  startedAt: number
  endedAt?: number
  /**
   * True for a job that shouldn't interrupt the user -- see handleStart and
   * handleDone below. It still appears in the job list like any other job.
   */
  quiet: boolean
  /**
   * True for a job attached to a real pty that can accept input (currently
   * only mas upgrade jobs, which may need a sudo password mid-run -- see
   * App.SendJobInput). Lets JobConsole show an input box for this job
   * without guessing from its output text.
   */
  interactive: boolean
  /**
   * What a running job that has printed nothing for a while is waiting on,
   * found by the backend from the job's process tree. Cleared when the job
   * prints again or finishes. Absent when it isn't waiting.
   */
  waiting?: WaitReason
  /**
   * For a queued job: its place in line (1 runs next; that many jobs, counting
   * the running one, are ahead of it) and the title of the running job it
   * waits for. See internal/jobs/queue.go.
   */
  position?: number
  waitingFor?: string
  /** Where a running job is, from brew's own output (see internal/jobs/progress.go). Gone once it ends. */
  progress?: JobProgress
  /** What went wrong, in plain words, for a failed job brew's output let mead recognise. */
  explanation?: FailExplanation
  /**
   * Starts the same job again. Set for a job started with runAction, so Retry
   * goes through the usual queue, and the caller's confirm.
   */
  retry?: () => Promise<string>
}

export interface JobQueuePayload {
  id: string
  /** 0 means the job left the queue and is running now. */
  position: number
  waitingFor?: string
}

/** The reasons the backend gives for a quiet job (internal/jobs/waiting.go). */
export type WaitReason = 'diskImage' | 'diskImageStuck' | 'password'

export interface JobWaitingPayload {
  id: string
  reason: WaitReason | ''
}

export type ToastType = 'success' | 'error' | 'info'

export interface JobStartPayload {
  id: string
  title: string
  quiet?: boolean
  interactive?: boolean
  position?: number
  waitingFor?: string
}

export interface JobProgressPayload extends JobProgress {
  id: string
}

export interface JobOutputPayload {
  id: string
  line: string
  stream: 'stdout' | 'stderr'
}

export interface JobDonePayload {
  id: string
  success: boolean
  exitCode: number
  error?: string
  /** The job never started: it was cancelled while it waited, or mead quit first. It did not fail. */
  cancelled?: boolean
}

export interface JobTrackerCallbacks {
  /** Called synchronously whenever the tracked job list changes, so a host (the jobs signal store) can mirror it. */
  onJobsChange: (jobs: JobState[]) => void
  onNotify: (type: ToastType, message: string, jobId: string) => void
  /** Words the finished-job toast. Defaults to English; the app passes the translated one. */
  describeResult?: (title: string, success: boolean, error?: string) => string
  /** Called when a job that isn't quiet finishes. */
  onJobDone?: (job: JobState) => void
  /** Called when a new job starts (e.g. to auto-select it / open a console). */
  onJobStarted?: (id: string) => void
  /**
   * Only notify about jobs started with this tracker's runAction, so a job isn't
   * announced in every window.
   */
  ownJobsOnly?: boolean
  /** Injectable clock, primarily for tests. */
  now?: () => number
}

function describeResultEnglish(title: string, success: boolean, error?: string): string {
  if (success) return `${title} finished`
  return error ? `${title} failed: ${error}` : `${title} failed`
}

export class JobTracker {
  private jobs: JobState[] = []
  private readonly resolvers = new Map<string, (job: JobState) => void>()
  private readonly actions = new Map<string, () => Promise<string>>()
  private readonly callbacks: JobTrackerCallbacks
  private readonly now: () => number

  constructor(callbacks: JobTrackerCallbacks) {
    this.callbacks = callbacks
    this.now = callbacks.now ?? (() => Date.now())
  }

  clearFinished(): void {
    const keep = this.jobs.filter((j) => j.status === 'running' || j.status === 'queued')
    for (const j of this.jobs) if (!keep.includes(j)) this.actions.delete(j.id)
    this.setJobs(keep)
  }

  private setJobs(next: JobState[]) {
    this.jobs = next
    this.callbacks.onJobsChange(next)
  }

  handleStart = (payload: JobStartPayload): void => {
    const quiet = payload.quiet ?? false
    const interactive = payload.interactive ?? false
    const position = payload.position ?? 0
    const queued = position > 0
    this.setJobs([
      ...this.jobs,
      {
        id: payload.id,
        title: payload.title,
        lines: [],
        status: queued ? 'queued' : 'running',
        startedAt: this.now(),
        quiet,
        interactive,
        retry: this.actions.get(payload.id),
        ...(queued ? { position, waitingFor: payload.waitingFor } : {}),
      },
    ])
    // A quiet job (e.g. the periodic background `brew update`, see
    // App.UpdateQuiet) still lands in the job list above, but shouldn't pop
    // open the console / steal focus the way a user-initiated action does.
    if (!quiet) {
      this.callbacks.onJobStarted?.(payload.id)
    }
  }

  handleOutput = (payload: JobOutputPayload): void => {
    this.setJobs(
      this.jobs.map((j) =>
        j.id === payload.id
          ? { ...j, waiting: undefined, lines: [...j.lines, { stream: payload.stream, text: payload.line }] }
          : j
      )
    )
  }

  /** A queued job moved up the line, or left it to run. */
  handleQueue = (payload: JobQueuePayload): void => {
    this.setJobs(
      this.jobs.map((j) => {
        if (j.id !== payload.id || (j.status !== 'queued' && j.status !== 'running')) return j
        if (payload.position > 0) {
          return { ...j, status: 'queued', position: payload.position, waitingFor: payload.waitingFor }
        }
        return { ...j, status: 'running', position: undefined, waitingFor: undefined, startedAt: this.now() }
      })
    )
  }

  /** Where a running job is. Ignored once it has ended, so a late event can't bring a strip back. */
  handleProgress = (payload: JobProgressPayload): void => {
    const { id, ...progress } = payload
    this.setJobs(this.jobs.map((j) => (j.id === id && j.status === 'running' ? { ...j, progress } : j)))
  }

  /** Attaches the backend's reading of a failed job. */
  setExplanation = (id: string, explanation: FailExplanation): void => {
    this.setJobs(this.jobs.map((j) => (j.id === id && j.status === 'error' ? { ...j, explanation } : j)))
  }

  handleWaiting = (payload: JobWaitingPayload): void => {
    this.setJobs(
      this.jobs.map((j) =>
        j.id === payload.id && j.status === 'running' ? { ...j, waiting: payload.reason || undefined } : j
      )
    )
  }

  handleDone = (payload: JobDonePayload): void => {
    const next = this.jobs.map((j) =>
      j.id === payload.id
        ? {
            ...j,
            status: (payload.cancelled ? 'cancelled' : payload.success ? 'success' : 'error') as JobState['status'],
            // A job that never started has no exit code to show.
            exitCode: payload.cancelled ? undefined : payload.exitCode,
            error: payload.error,
            endedAt: this.now(),
            progress: undefined,
            waiting: undefined,
            position: undefined,
            waitingFor: undefined,
          }
        : j
    )
    this.setJobs(next)

    const job = next.find((j) => j.id === payload.id)
    if (!job) return

    const resolve = this.resolvers.get(payload.id)
    if (resolve) {
      resolve(job)
      this.resolvers.delete(payload.id)
    }

    // A quiet job never surfaces a completion toast, success or failure --
    // that's the whole point of it being quiet (see handleStart). The
    // caller (App.tsx's periodic background update) is responsible for
    // logging a failure itself if it wants that visible for debugging.
    if (job.quiet) return
    // A cancelled job is not news: no toast, no notification. The console shows it.
    if (job.status === 'cancelled') return
    this.callbacks.onJobDone?.(job)
    if (this.callbacks.ownJobsOnly && !resolve) return

    const describe = this.callbacks.describeResult ?? describeResultEnglish
    this.callbacks.onNotify(
      payload.success ? 'success' : 'error',
      describe(job.title, payload.success, payload.error),
      job.id
    )
  }

  /**
   * Runs a Wails-bound RPC that starts a background job and returns its id.
   * Resolves once the job reaches a terminal state, even if `job:done` (and
   * `job:start`) already fired before `action()`'s own promise resolved.
   */
  runAction = async (action: () => Promise<string>): Promise<JobState> => {
    const id = await action()
    this.actions.set(id, action)
    if (this.jobs.some((j) => j.id === id)) {
      this.setJobs(this.jobs.map((j) => (j.id === id ? { ...j, retry: action } : j)))
    }
    // `this.jobs` is updated synchronously by handleStart/handleDone above,
    // independent of any Preact re-render, so this reliably reflects a
    // job:done that raced ahead of `action()` resolving.
    const existing = this.jobs.find((j) => j.id === id)
    if (existing && existing.status !== 'running' && existing.status !== 'queued') {
      return existing
    }
    return new Promise<JobState>((resolve) => {
      this.resolvers.set(id, resolve)
    })
  }
}
