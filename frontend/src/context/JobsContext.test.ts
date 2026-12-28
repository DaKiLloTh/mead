import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  handlers: {} as Record<string, (event: { data: unknown }) => void>,
  notifyJobDone: vi.fn(async (..._args: unknown[]) => {}),
  explainJob: vi.fn(async (_id: string): Promise<unknown> => null),
}))
vi.mock('@wailsio/runtime', () => ({
  Events: { On: (name: string, fn: (event: { data: unknown }) => void) => (m.handlers[name] = fn) },
}))
vi.mock('../lib/api', () => ({ api: { notifyJobDone: m.notifyJobDone, explainJob: m.explainJob } }))
vi.mock('../i18n', () => ({ default: { t: (key: string) => key } }))

import {
  consoleOpenSignal,
  jobsSignal,
  selectedJobIdSignal,
  startJobEvents,
  toastsSignal,
  useJobs,
} from './JobsContext'

const send = (name: string, data: unknown) => m.handlers[name]({ data })
const run = (id: string, success: boolean, quiet = false) => {
  send('job:start', { id, title: `Upgrade ${id}`, quiet })
  send('job:done', { id, success, exitCode: success ? 0 : 1 })
}

startJobEvents()
beforeEach(() => {
  m.notifyJobDone.mockClear()
  m.explainJob.mockClear()
})

it('notifies about finished jobs, apart from quiet ones', () => {
  run('wget', true)
  run('jq', false)
  run('refresh', true, true)
  expect(m.notifyJobDone.mock.calls).toEqual([
    ['wget', 'Upgrade wget', 'jobConsole.notifyDone'],
    ['jq', 'Upgrade jq', 'jobConsole.notifyFailed'],
  ])
})

it('carries on when a notification fails', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  m.notifyJobDone.mockRejectedValueOnce(new Error('nope'))
  run('curl', true)
  await vi.waitFor(() => expect(log).toHaveBeenCalled())
  log.mockRestore()
})

it('opens the job whose notification was clicked', () => {
  run('first', true)
  run('second', true)
  consoleOpenSignal.value = false
  send('job:show', 'first')
  expect(selectedJobIdSignal.value).toBe('first')
  expect(consoleOpenSignal.value).toBe(true)

  // One from before mead was last opened.
  consoleOpenSignal.value = false
  send('job:show', 'long-gone')
  expect(consoleOpenSignal.value).toBe(false)
})

describe('toasts', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    toastsSignal.value = []
  })
  afterEach(() => vi.useRealTimers())

  it('removes a success toast after 5 seconds', () => {
    useJobs().notify('success', 'done')
    vi.advanceTimersByTime(4999)
    expect(toastsSignal.value).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(toastsSignal.value).toHaveLength(0)
  })

  it('keeps an error toast until it is dismissed', () => {
    useJobs().notify('error', 'broke')
    vi.advanceTimersByTime(60_000)
    expect(toastsSignal.value).toHaveLength(1)
    useJobs().dismissToast(toastsSignal.value[0].id)
    expect(toastsSignal.value).toHaveLength(0)
  })

  it('holds a toast while it is hovered or focused and restarts the timer on leave', () => {
    useJobs().notify('success', 'done')
    const { id } = toastsSignal.value[0]
    useJobs().pauseToast(id)
    vi.advanceTimersByTime(30_000)
    expect(toastsSignal.value).toHaveLength(1)
    useJobs().resumeToast(id)
    vi.advanceTimersByTime(5000)
    expect(toastsSignal.value).toHaveLength(0)
  })

  it('does not start a timer for an error toast on resume', () => {
    useJobs().notify('error', 'broke')
    const { id } = toastsSignal.value[0]
    useJobs().pauseToast(id)
    useJobs().resumeToast(id)
    vi.advanceTimersByTime(60_000)
    expect(toastsSignal.value).toHaveLength(1)
  })
})

describe('progress and failure explanations', () => {
  const job = (id: string) => jobsSignal.value.find((j) => j.id === id)!
  const offline = {
    kind: 'offline',
    summary: 's',
    cause: 'c',
    nextStep: 'n',
    action: '',
    retry: true,
    command: 'curl -I https://formulae.brew.sh',
  }

  it('shows where a running job is, and forgets it when the job ends', () => {
    send('job:start', { id: 'p1', title: 'Upgrade p1' })
    send('job:progress', { id: 'p1', step: 'downloading', package: 'ripgrep', index: 3, total: 12, percent: 45 })
    expect(job('p1').progress).toMatchObject({ step: 'downloading', index: 3, total: 12, percent: 45 })
    send('job:done', { id: 'p1', success: true, exitCode: 0 })
    expect(job('p1').progress).toBeUndefined()
    send('job:progress', { id: 'p1', step: 'late', percent: -1 })
    expect(job('p1').progress).toBeUndefined()
  })

  it('asks what went wrong with a failed job, and puts it on the job and its toast', async () => {
    toastsSignal.value = []
    m.explainJob.mockResolvedValueOnce(offline)
    run('x1', false)
    await vi.waitFor(() => expect(job('x1').explanation?.kind).toBe('offline'))
    expect(m.explainJob).toHaveBeenCalledWith('x1')
    expect(toastsSignal.value.find((t) => t.jobId === 'x1')?.explanation?.kind).toBe('offline')
  })

  it('does not ask about a job that worked or was cancelled', () => {
    run('ok1', true)
    send('job:start', { id: 'c1', title: 'Install c1', position: 1 })
    send('job:done', { id: 'c1', success: false, exitCode: -1, cancelled: true })
    expect(m.explainJob).not.toHaveBeenCalled()
  })

  it('shows nothing for a failure it does not know or a kind this build has no text for', async () => {
    m.explainJob.mockResolvedValueOnce(null)
    run('u1', false)
    m.explainJob.mockResolvedValueOnce({ ...offline, kind: 'from-the-future' })
    run('u2', false)
    await vi.waitFor(() => expect(m.explainJob).toHaveBeenCalledTimes(2))
    await Promise.resolve()
    expect(job('u1').explanation).toBeUndefined()
    expect(job('u2').explanation).toBeUndefined()
  })

  it('carries on when explaining fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    m.explainJob.mockRejectedValueOnce(new Error('nope'))
    run('e1', false)
    await vi.waitFor(() => expect(log).toHaveBeenCalled())
    expect(job('e1').status).toBe('error')
    log.mockRestore()
  })
})
