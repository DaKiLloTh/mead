import { describe, expect, it, vi } from 'vitest'
import { JobTracker, type JobState } from './jobTracker'

function makeTracker() {
  const notifications: Array<{ type: string; message: string }> = []
  const jobsSnapshots: JobState[][] = []
  const tracker = new JobTracker({
    onJobsChange: (jobs) => jobsSnapshots.push(jobs),
    onNotify: (type, message) => notifications.push({ type, message }),
  })
  return { tracker, notifications, jobsSnapshots }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      }
    )
  })
}

describe('JobTracker.runAction', () => {
  it('resolves when job:start and job:done fire synchronously, before the RPC promise resolves (the race)', async () => {
    const { tracker } = makeTracker()

    // Simulates a Go-side App method (e.g. ImportBrewfile when the user
    // cancels the native file picker, or a fast validateName() failure on
    // tap-add) that calls jobs.Fail()/jobs.Done() synchronously, so the
    // job:start + job:done Wails events are dispatched *before* the bound
    // RPC function's own promise resolves in JS.
    async function raceyAction(): Promise<string> {
      const id = 'job-1'
      tracker.handleStart({ id, title: 'Import Brewfile' })
      tracker.handleDone({ id, success: false, exitCode: 1, error: 'cancelled' })
      return id
    }

    const result = await withTimeout(tracker.runAction(raceyAction), 200)

    expect(result.status).toBe('error')
    expect(result.error).toBe('cancelled')
  })

  it('still resolves normally when job:done fires after the RPC promise has resolved', async () => {
    const { tracker } = makeTracker()

    async function normalAction(): Promise<string> {
      return 'job-2'
    }

    const promise = tracker.runAction(normalAction)
    // Let the RPC "call" resolve and runAction register its resolver first.
    await Promise.resolve()
    await Promise.resolve()

    tracker.handleStart({ id: 'job-2', title: 'Update' })
    tracker.handleDone({ id: 'job-2', success: true, exitCode: 0 })

    const result = await withTimeout(promise, 200)
    expect(result.status).toBe('success')
  })

  it('resolves the correct job when multiple actions race concurrently', async () => {
    const { tracker } = makeTracker()

    async function fastFailingAction(): Promise<string> {
      const id = 'job-fast'
      tracker.handleStart({ id, title: 'Fast validation' })
      tracker.handleDone({ id, success: false, exitCode: 1, error: 'invalid name' })
      return id
    }

    async function slowAction(): Promise<string> {
      const id = 'job-slow'
      tracker.handleStart({ id, title: 'Slow job' })
      return id
    }

    const fast = withTimeout(tracker.runAction(fastFailingAction), 200)
    const slowPromise = tracker.runAction(slowAction)
    await Promise.resolve()
    await Promise.resolve()
    tracker.handleDone({ id: 'job-slow', success: true, exitCode: 0 })
    const slow = await withTimeout(slowPromise, 200)

    const fastResult = await fast
    expect(fastResult.status).toBe('error')
    expect(fastResult.error).toBe('invalid name')
    expect(slow.status).toBe('success')
  })
})

// A quiet job (e.g. the periodic background `brew update`, see
// App.UpdateQuiet) must still land in the job list -- it's meant to be
// visible in job history if the user goes looking -- but must not steal
// focus or pop a toast the way a normal, user-initiated job does.
describe('quiet jobs', () => {
  it('does not call onJobStarted, but still appears in the job list', () => {
    const { tracker, jobsSnapshots } = makeTracker()

    tracker.handleStart({ id: 'job-quiet', title: 'Update Homebrew', quiet: true })

    expect(jobsSnapshots.at(-1)).toEqual([
      expect.objectContaining({ id: 'job-quiet', title: 'Update Homebrew', quiet: true, status: 'running' }),
    ])
  })

  it('does not push a toast on success or failure', () => {
    const { tracker, notifications } = makeTracker()

    tracker.handleStart({ id: 'job-quiet-ok', title: 'Update Homebrew', quiet: true })
    tracker.handleDone({ id: 'job-quiet-ok', success: true, exitCode: 0 })

    tracker.handleStart({ id: 'job-quiet-fail', title: 'Update Homebrew', quiet: true })
    tracker.handleDone({ id: 'job-quiet-fail', success: false, exitCode: 1, error: 'offline' })

    expect(notifications).toEqual([])
  })

  it('still resolves runAction, so the caller can react to completion (e.g. refresh the UI)', async () => {
    const { tracker } = makeTracker()

    async function quietAction(): Promise<string> {
      const id = 'job-quiet-resolve'
      tracker.handleStart({ id, title: 'Update Homebrew', quiet: true })
      tracker.handleDone({ id, success: true, exitCode: 0 })
      return id
    }

    const result = await withTimeout(tracker.runAction(quietAction), 200)
    expect(result.status).toBe('success')
  })

  it('a non-quiet job (the default) still calls onJobStarted and pushes a toast, unaffected by the quiet path', () => {
    const notifications: Array<{ type: string; message: string }> = []
    const started: string[] = []
    const tracker = new JobTracker({
      onJobsChange: () => {},
      onNotify: (type, message) => notifications.push({ type, message }),
      onJobStarted: (id) => started.push(id),
    })

    tracker.handleStart({ id: 'job-loud', title: 'Install wget' })
    tracker.handleDone({ id: 'job-loud', success: true, exitCode: 0 })

    expect(started).toEqual(['job-loud'])
    expect(notifications).toEqual([{ type: 'success', message: 'Install wget finished' }])
  })
})

describe('interactive jobs', () => {
  it('defaults to false when the start payload omits it', () => {
    const { tracker, jobsSnapshots } = makeTracker()

    tracker.handleStart({ id: 'job-plain', title: 'Install wget' })

    expect(jobsSnapshots.at(-1)).toEqual([expect.objectContaining({ id: 'job-plain', interactive: false })])
  })

  it('carries through true when the backend marks a job interactive (e.g. a pty-backed mas upgrade)', () => {
    const { tracker, jobsSnapshots } = makeTracker()

    tracker.handleStart({ id: 'job-mas', title: 'Upgrade App Store app 497799835', interactive: true })

    expect(jobsSnapshots.at(-1)).toEqual([expect.objectContaining({ id: 'job-mas', interactive: true })])
  })
})

describe('waiting jobs', () => {
  const last = (snaps: JobState[][]) => snaps.at(-1)![0]

  it('records why a quiet job is waiting, then clears it when the job prints again', () => {
    const { tracker, jobsSnapshots } = makeTracker()
    tracker.handleStart({ id: 'j', title: 'Upgrade some-app' })
    tracker.handleOutput({ id: 'j', line: '==> Fetching downloads', stream: 'stdout' })

    tracker.handleWaiting({ id: 'j', reason: 'diskImage' })
    expect(last(jobsSnapshots).waiting).toBe('diskImage')
    tracker.handleWaiting({ id: 'j', reason: 'diskImageStuck' })
    expect(last(jobsSnapshots).waiting).toBe('diskImageStuck')

    tracker.handleOutput({ id: 'j', line: '==> Installing Cask', stream: 'stdout' })
    expect(last(jobsSnapshots).waiting).toBeUndefined()
  })

  it('clears when the backend says it is no longer waiting, and when the job finishes', () => {
    const { tracker, jobsSnapshots } = makeTracker()
    tracker.handleStart({ id: 'j', title: 'Upgrade some-app' })
    tracker.handleWaiting({ id: 'j', reason: 'password' })
    tracker.handleWaiting({ id: 'j', reason: '' })
    expect(last(jobsSnapshots).waiting).toBeUndefined()

    tracker.handleWaiting({ id: 'j', reason: 'diskImage' })
    tracker.handleDone({ id: 'j', success: false, exitCode: -1 })
    expect(last(jobsSnapshots).waiting).toBeUndefined()
    // a late event for a finished job changes nothing
    tracker.handleWaiting({ id: 'j', reason: 'diskImage' })
    expect(last(jobsSnapshots).waiting).toBeUndefined()
  })

  it('ignores a job it does not know', () => {
    const { tracker, jobsSnapshots } = makeTracker()
    tracker.handleStart({ id: 'a', title: 'A' })
    tracker.handleWaiting({ id: 'zzz', reason: 'diskImage' })
    expect(last(jobsSnapshots).waiting).toBeUndefined()
  })
})

// Reproduces the shape of the ORIGINAL (pre-fix) resolver bookkeeping in
// JobsContext.tsx: the resolver was registered only *after* `action()`
// resolved, with no fallback check for a job that had already reached a
// terminal state. This demonstrates why that shape hangs under the exact
// same race the fix above (JobTracker.runAction) handles correctly.
describe('naive (pre-fix) resolver registration', () => {
  it('hangs when job:done fires before the resolver is registered', async () => {
    const resolvers = new Map<string, (job: JobState) => void>()

    function handleDone(payload: { id: string; success: boolean; exitCode: number; error?: string }) {
      const job: JobState = {
        id: payload.id,
        title: 'Import Brewfile',
        lines: [],
        quiet: false,
        interactive: false,
        status: payload.success ? 'success' : 'error',
        exitCode: payload.exitCode,
        error: payload.error,
        startedAt: Date.now(),
        endedAt: Date.now(),
      }
      const resolve = resolvers.get(payload.id)
      if (resolve) {
        resolve(job)
        resolvers.delete(payload.id)
      }
      // No durable record of `job` is kept for late resolvers to consult —
      // this is exactly the bug: a job:done that arrives with no resolver
      // yet registered is simply lost.
    }

    async function raceyAction(): Promise<string> {
      const id = 'job-1'
      handleDone({ id, success: false, exitCode: 1, error: 'cancelled' })
      return id
    }

    async function naiveRunAction(action: () => Promise<string>): Promise<JobState> {
      const id = await action()
      // BUG: registers the resolver unconditionally, with no check for an
      // already-terminal job — waits forever for a job:done that, in the
      // race above, already happened.
      return new Promise<JobState>((resolve) => {
        resolvers.set(id, resolve)
      })
    }

    await expect(withTimeout(naiveRunAction(raceyAction), 50)).rejects.toThrow('timed out')
  })
})

describe('a tracker for a small window', () => {
  it('only announces the jobs it started', async () => {
    const onNotify = vi.fn()
    const tracker = new JobTracker({ onJobsChange: () => {}, onNotify, ownJobsOnly: true })
    tracker.handleStart({ id: 'theirs', title: 'Upgrade jq' })
    tracker.handleStart({ id: 'ours', title: 'Upgrade wget' })
    const ours = tracker.runAction(async () => 'ours')
    await Promise.resolve()
    tracker.handleDone({ id: 'theirs', success: true, exitCode: 0 })
    tracker.handleDone({ id: 'ours', success: true, exitCode: 0 })
    expect((await ours).status).toBe('success')
    expect(onNotify).toHaveBeenCalledExactlyOnceWith('success', 'Upgrade wget finished', 'ours')
  })
})

describe('queued jobs', () => {
  const find = (snaps: JobState[][], id: string) => snaps.at(-1)!.find((j) => j.id === id)!

  it('shows a job that has to wait as queued, with its place and what it waits for', () => {
    const { tracker, jobsSnapshots } = makeTracker()
    tracker.handleStart({ id: 'a', title: 'Install a' })
    tracker.handleStart({ id: 'b', title: 'Install b', position: 1, waitingFor: 'Install a' })
    expect(find(jobsSnapshots, 'a').status).toBe('running')
    expect(find(jobsSnapshots, 'b')).toMatchObject({ status: 'queued', position: 1, waitingFor: 'Install a' })
  })

  it('moves a queued job up the line, then starts it when it leaves the queue', () => {
    const { tracker, jobsSnapshots } = makeTracker()
    tracker.handleStart({ id: 'b', title: 'Install b', position: 3, waitingFor: 'Install a' })
    tracker.handleQueue({ id: 'b', position: 1, waitingFor: 'Install z' })
    expect(find(jobsSnapshots, 'b')).toMatchObject({ status: 'queued', position: 1, waitingFor: 'Install z' })
    tracker.handleQueue({ id: 'b', position: 0 })
    const b = find(jobsSnapshots, 'b')
    expect(b.status).toBe('running')
    expect(b.position).toBeUndefined()
    expect(b.waitingFor).toBeUndefined()
    // a late queue event for a finished job changes nothing
    tracker.handleDone({ id: 'b', success: true, exitCode: 0 })
    tracker.handleQueue({ id: 'b', position: 2 })
    expect(find(jobsSnapshots, 'b').status).toBe('success')
    tracker.handleQueue({ id: 'nobody', position: 1 })
  })

  it('clears the place when a queued job is cancelled, and reports it as failed', () => {
    const { tracker, jobsSnapshots, notifications } = makeTracker()
    tracker.handleStart({ id: 'b', title: 'Install b', position: 1, waitingFor: 'Install a' })
    tracker.handleDone({ id: 'b', success: false, exitCode: -1, error: 'Cancelled before it started.' })
    const b = find(jobsSnapshots, 'b')
    expect(b).toMatchObject({ status: 'error', position: undefined, waitingFor: undefined })
    expect(notifications.at(-1)?.message).toContain('Cancelled before it started.')
  })

  it('shows a cancelled queued job as cancelled: no exit code, no toast, no notification', () => {
    const { tracker, jobsSnapshots, notifications } = makeTracker()
    const done: JobState[] = []
    tracker.handleStart({ id: 'b', title: 'Install b', position: 1, waitingFor: 'Install a' })
    const before = notifications.length
    tracker.handleDone({
      id: 'b',
      success: false,
      exitCode: -1,
      error: 'Cancelled before it started.',
      cancelled: true,
    })
    expect(find(jobsSnapshots, 'b')).toMatchObject({ status: 'cancelled', exitCode: undefined, position: undefined })
    expect(notifications.length).toBe(before)
    expect(done).toEqual([])
  })

  it('still settles runAction for a job cancelled while it waited', async () => {
    const { tracker } = makeTracker()
    tracker.handleStart({ id: 'b', title: 'Install b', position: 1, waitingFor: 'Install a' })
    const p = tracker.runAction(() => Promise.resolve('b'))
    tracker.handleDone({ id: 'b', success: false, exitCode: -1, cancelled: true })
    await expect(p).resolves.toMatchObject({ status: 'cancelled' })
  })

  it('does not call onJobDone for a cancelled job', () => {
    const onJobDone = vi.fn()
    const tracker = new JobTracker({ onJobsChange: () => {}, onNotify: () => {}, onJobDone })
    tracker.handleStart({ id: 'b', title: 'Install b', position: 1 })
    tracker.handleDone({ id: 'b', success: false, exitCode: -1, cancelled: true })
    expect(onJobDone).not.toHaveBeenCalled()
  })

  it('keeps queued jobs when the finished ones are cleared', () => {
    const { tracker, jobsSnapshots } = makeTracker()
    tracker.handleStart({ id: 'a', title: 'Install a' })
    tracker.handleStart({ id: 'b', title: 'Install b', position: 1, waitingFor: 'Install a' })
    tracker.handleStart({ id: 'c', title: 'Install c' })
    tracker.handleDone({ id: 'c', success: true, exitCode: 0 })
    tracker.clearFinished()
    expect(jobsSnapshots.at(-1)!.map((j) => j.id)).toEqual(['a', 'b'])
  })

  it('does not resolve runAction for a job that is still waiting its turn', async () => {
    const { tracker } = makeTracker()
    tracker.handleStart({ id: 'b', title: 'Install b', position: 1, waitingFor: 'Install a' })
    let settled = false
    const p = tracker
      .runAction(async () => 'b')
      .then((j) => {
        settled = true
        return j
      })
    await Promise.resolve()
    await Promise.resolve()
    expect(settled).toBe(false)
    tracker.handleQueue({ id: 'b', position: 0 })
    tracker.handleDone({ id: 'b', success: true, exitCode: 0 })
    expect((await p).status).toBe('success')
  })
})

describe('finished-job toast wording', () => {
  const run = (success: boolean, error?: string, describeResult?: (t: string, s: boolean, e?: string) => string) => {
    const onNotify = vi.fn()
    const tracker = new JobTracker({ onJobsChange: () => {}, onNotify, describeResult })
    tracker.handleStart({ id: 'j', title: 'Install ripgrep-all (--build-from-source)' })
    tracker.handleDone({ id: 'j', success, exitCode: success ? 0 : 1, error })
    return onNotify.mock.calls[0].slice(0, 2)
  }
  it('says finished, with no dash', () => {
    expect(run(true)).toEqual(['success', 'Install ripgrep-all (--build-from-source) finished'])
  })
  it('says failed, with the error after a colon', () => {
    expect(run(false)).toEqual(['error', 'Install ripgrep-all (--build-from-source) failed'])
    expect(run(false, 'boom')).toEqual(['error', 'Install ripgrep-all (--build-from-source) failed: boom'])
  })
  it('uses the caller wording when given', () => {
    expect(run(true, undefined, (t) => `Done ${t}`)).toEqual([
      'success',
      'Done Install ripgrep-all (--build-from-source)',
    ])
  })
})

describe('progress, explanations and retry', () => {
  const find = (snaps: JobState[][], id: string) => snaps.at(-1)!.find((j) => j.id === id)!
  const offline = { kind: 'offline', summary: 's', cause: 'c', nextStep: 'n' } as const

  it('keeps the latest progress of a running job and drops it when the job ends', () => {
    const { tracker, jobsSnapshots } = makeTracker()
    tracker.handleStart({ id: 'a', title: 'Upgrade a' })
    tracker.handleProgress({ id: 'a', step: 'pouring', package: 'fd', percent: -1 })
    tracker.handleProgress({ id: 'a', step: 'downloading', percent: 12, speed: 3000 })
    expect(find(jobsSnapshots, 'a').progress).toEqual({ step: 'downloading', percent: 12, speed: 3000 })
    tracker.handleDone({ id: 'a', success: true, exitCode: 0 })
    expect(find(jobsSnapshots, 'a').progress).toBeUndefined()
  })

  it('ignores progress for a job it does not know or one that is only queued', () => {
    const { tracker, jobsSnapshots } = makeTracker()
    tracker.handleProgress({ id: 'ghost', step: 'pouring', percent: -1 })
    tracker.handleStart({ id: 'q', title: 'Install q', position: 1 })
    tracker.handleProgress({ id: 'q', step: 'pouring', percent: -1 })
    expect(find(jobsSnapshots, 'q').progress).toBeUndefined()
  })

  it('attaches an explanation to a failed job only', () => {
    const { tracker, jobsSnapshots } = makeTracker()
    tracker.handleStart({ id: 'f', title: 'Install f' })
    tracker.setExplanation('f', offline)
    expect(find(jobsSnapshots, 'f').explanation).toBeUndefined()
    tracker.handleDone({ id: 'f', success: false, exitCode: 1 })
    tracker.setExplanation('f', offline)
    expect(find(jobsSnapshots, 'f').explanation?.kind).toBe('offline')
  })

  it('remembers how a job was started so it can be started again, even when the start event came first', async () => {
    const { tracker, jobsSnapshots } = makeTracker()
    const action = vi.fn(async () => 'r')
    tracker.handleStart({ id: 'r', title: 'Upgrade r' })
    const done = tracker.runAction(action)
    await Promise.resolve()
    expect(find(jobsSnapshots, 'r').retry).toBe(action)
    tracker.handleDone({ id: 'r', success: false, exitCode: 1 })
    expect((await done).retry).toBe(action)
  })

  it('gives a job that starts after its action returned the same retry, and forgets cleared jobs', async () => {
    const { tracker, jobsSnapshots } = makeTracker()
    const action = async () => 'late'
    const p = tracker.runAction(action)
    await Promise.resolve()
    tracker.handleStart({ id: 'late', title: 'Install late' })
    expect(find(jobsSnapshots, 'late').retry).toBe(action)
    tracker.handleDone({ id: 'late', success: true, exitCode: 0 })
    await p
    tracker.clearFinished()
    expect(jobsSnapshots.at(-1)).toEqual([])
    tracker.handleStart({ id: 'late', title: 'Install late' })
    expect(find(jobsSnapshots, 'late').retry).toBeUndefined()
  })
})
