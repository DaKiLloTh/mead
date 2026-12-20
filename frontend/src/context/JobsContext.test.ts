import { beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  handlers: {} as Record<string, (event: { data: unknown }) => void>,
  notifyJobDone: vi.fn(async (..._args: unknown[]) => {}),
}))
vi.mock('@wailsio/runtime', () => ({
  Events: { On: (name: string, fn: (event: { data: unknown }) => void) => (m.handlers[name] = fn) },
}))
vi.mock('../lib/api', () => ({ api: { notifyJobDone: m.notifyJobDone } }))
vi.mock('../i18n', () => ({ default: { t: (key: string) => key } }))

import { consoleOpenSignal, selectedJobIdSignal, startJobEvents } from './JobsContext'

const send = (name: string, data: unknown) => m.handlers[name]({ data })
const run = (id: string, success: boolean, quiet = false) => {
  send('job:start', { id, title: `Upgrade ${id}`, quiet })
  send('job:done', { id, success, exitCode: success ? 0 : 1 })
}

startJobEvents()
beforeEach(() => m.notifyJobDone.mockClear())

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
