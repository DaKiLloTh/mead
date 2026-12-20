import { expect, it, vi } from 'vitest'

type Handler = (event: { sender?: string; data: unknown }) => void
const m = vi.hoisted(() => ({
  handler: undefined as unknown,
  emit: vi.fn((..._args: unknown[]) => Promise.resolve(false)),
  changeLanguage: vi.fn(),
  refreshHere: vi.fn(),
  loadUserData: vi.fn(),
}))
vi.mock('@wailsio/runtime', () => ({
  Events: { On: (_name: string, fn: unknown) => (m.handler = fn), Emit: m.emit },
  Window: { Name: async () => 'main' },
}))
vi.mock('../i18n', async () => {
  const { signal } = await import('@preact/signals')
  const languageSignal = signal('en')
  m.changeLanguage.mockImplementation((lng: string) => (languageSignal.value = lng))
  return { default: { changeLanguage: m.changeLanguage }, languageSignal }
})
vi.mock('./RefreshSignal', () => ({ refreshHere: m.refreshHere }))
vi.mock('./UserDataContext', () => ({ loadUserData: m.loadUserData }))

import { languageSignal } from '../i18n'
import { broadcast } from '../lib/broadcast'
import { capabilitiesSignal } from './CapabilitiesSignal'
import { defaultCapabilities } from './capabilitiesCache'
import { textSizeSignal } from './TextSizeSignal'
import { startWindowSync } from './windowSync'

const receive = (data: unknown, sender = 'settings') => (m.handler as Handler)({ sender, data })

it('keeps windows in step without sending a change back', async () => {
  // Nowhere to send to until it knows there can be other windows.
  broadcast({ type: 'refresh' })
  expect(m.emit).not.toHaveBeenCalled()
  capabilitiesSignal.value = { caps: defaultCapabilities, loading: false, error: null }

  await startWindowSync()
  await startWindowSync() // a second call adds nothing
  expect(m.emit).not.toHaveBeenCalled()

  languageSignal.value = 'de'
  textSizeSignal.value = 'lg'
  expect(m.emit.mock.calls).toEqual([
    ['window:change', { type: 'language', value: 'de' }],
    ['window:change', { type: 'textSize', value: 'lg' }],
  ])

  m.emit.mockClear()
  receive({ type: 'language', value: 'fr' })
  receive({ type: 'textSize', value: 'sm' })
  receive({ type: 'refresh' })
  receive({ type: 'userData' })
  expect(languageSignal.value).toBe('fr')
  expect(textSizeSignal.value).toBe('sm')
  expect(m.refreshHere).toHaveBeenCalledOnce()
  expect(m.loadUserData).toHaveBeenCalledOnce()
  expect(m.emit).not.toHaveBeenCalled()

  // Its own message, which Wails sends to every window.
  receive({ type: 'refresh' }, 'main')
  expect(m.refreshHere).toHaveBeenCalledOnce()

  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  m.emit.mockRejectedValueOnce(new Error('nope'))
  broadcast({ type: 'refresh' })
  await vi.waitFor(() => expect(log).toHaveBeenCalled())
  log.mockRestore()
})
