import { expect, it, vi } from 'vitest'

const { listeners, On } = vi.hoisted(() => {
  const listeners: Record<string, (event: { data: unknown }) => void> = {}
  return { listeners, On: vi.fn((name: string, fn: (event: { data: unknown }) => void) => (listeners[name] = fn)) }
})
vi.mock('@wailsio/runtime', () => ({ Events: { On }, Call: {} }))

import { consoleOpenSignal, jobsSignal, selectedJobIdSignal, startJobEvents } from './JobsContext'

it("follows a job from the backend's events", () => {
  startJobEvents()
  startJobEvents() // a second call adds nothing
  expect(On).toHaveBeenCalledTimes(3)

  listeners['job:start']({ data: { id: 'a', title: 'Doctor' } })
  expect(selectedJobIdSignal.value).toBe('a')
  expect(consoleOpenSignal.value).toBe(true)

  listeners['job:output']({ data: { id: 'a', stream: 'stdout', line: 'Your system is ready to brew.' } })
  expect(jobsSignal.value[0]).toMatchObject({ title: 'Doctor', status: 'running' })
  expect(jobsSignal.value[0].lines).toEqual([{ stream: 'stdout', text: 'Your system is ready to brew.' }])

  listeners['job:done']({ data: { id: 'a', success: true, exitCode: 0 } })
  expect(jobsSignal.value[0].status).toBe('success')
})
