// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../lib/api', () => ({ api: { uiReport: vi.fn(), assistantChat: vi.fn(), chatSettings: vi.fn() } }))
vi.mock('@wailsio/runtime', () => ({ Events: { On: () => () => {} } }))

import { prepareScriptedChat, replyChunks, runTour, type TourStep } from './GuideTour'
import {
  chatDraftSignal,
  chatEnabledSignal,
  chatSignal,
  panelOpenSignal,
  resetChatForTests,
} from './AssistantChatSignal'
import { pointingSignal, resetGuideCursorForTests } from './GuideCursorSignal'
import { viewRequestSignal } from './NavigationSignal'
import { resetScreenForTests, screenViewSignal } from './ScreenContextSignal'

function addGuide(id: string) {
  const el = document.createElement('button')
  el.setAttribute('data-guide', id)
  el.getBoundingClientRect = () => ({ left: 1, top: 1, width: 50, height: 20 }) as DOMRect
  document.body.append(el)
}

beforeEach(() => {
  vi.useFakeTimers()
  resetChatForTests()
  resetGuideCursorForTests()
  resetScreenForTests()
  viewRequestSignal.value = null
  prepareScriptedChat()
})
afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ''
})

const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms)
async function until(ok: () => boolean) {
  for (let i = 0; i < 500 && !ok(); i++) await advance(10)
  expect(ok()).toBe(true)
}
const replies = () => chatSignal.value.items.filter((i) => i.kind === 'reply').map((i) => (i as { text: string }).text)

describe('replyChunks', () => {
  it('splits into a few words at a time and loses nothing', () => {
    const text = 'Updates are under Updates in the sidebar, and Upgrade all is at the top.'
    const chunks = replyChunks(text)
    expect(chunks.length).toBeGreaterThan(3)
    expect(chunks.join('')).toBe(text)
    expect(replyChunks('')).toEqual([])
    expect(replyChunks('one')).toEqual(['one'])
  })
})

describe('runTour', () => {
  it('works without any assistant: prepareScriptedChat turns the chat on and ready', () => {
    expect(chatEnabledSignal.value).toBe(true)
    expect(chatSignal.value.state).toBe('ready')
  })

  it('opens a view, points at a control and takes the pointer away', async () => {
    addGuide('updates-upgrade-all')
    screenViewSignal.value = 'updates'
    const onStep = vi.fn()
    const tour = runTour([{ openView: 'updates', point: 'updates-upgrade-all', tip: 'Here it is', waitMs: 1000 }], {
      onStep,
    })
    await advance(400)
    expect(viewRequestSignal.value?.view).toBe('updates')
    expect(pointingSignal.value).toMatchObject({ id: 'updates-upgrade-all', tip: 'Here it is' })
    expect(tour.step.value).toBe(0)
    await advance(1500)
    expect(await tour.done).toBe('finished')
    expect(pointingSignal.value).toBeNull()
    expect(onStep).toHaveBeenCalledWith(0, expect.objectContaining({ point: 'updates-upgrade-all' }))
    expect(tour.step.value).toBe(-1)
  })

  it('types into the message box, sends it, and streams a scripted reply', async () => {
    const tour = runTour([{ type: 'Where do I upgrade?', send: true, reply: 'Open Updates and press Upgrade all.' }], {
      typeMs: 10,
      chunkMs: 20,
    })
    await advance(300)
    expect(panelOpenSignal.value).toBe(true)
    expect(chatDraftSignal.value.length).toBeGreaterThan(0)
    expect('Where do I upgrade?'.startsWith(chatDraftSignal.value)).toBe(true)
    await until(() => chatSignal.value.items.some((i) => i.kind === 'user'))
    const user = chatSignal.value.items.find((i) => i.kind === 'user') as { text: string }
    expect(user.text).toBe('Where do I upgrade?')
    expect(chatDraftSignal.value).toBe('')
    // The reply arrives a chunk at a time while the chat is busy.
    await until(() => replies().length > 0)
    expect(chatSignal.value.state).toBe('busy')
    expect(replies().join('')).not.toBe('Open Updates and press Upgrade all.')
    await advance(3000)
    expect(await tour.done).toBe('finished')
    expect(replies().join('')).toBe('Open Updates and press Upgrade all.')
    expect(chatSignal.value.state).toBe('ready')
  })

  it('can be paused and resumed, and a pause holds every step', async () => {
    const steps: TourStep[] = [{ waitMs: 1000 }, { waitMs: 1000 }]
    const onStep = vi.fn()
    const tour = runTour(steps, { onStep })
    await advance(500)
    tour.pause()
    expect(tour.paused.value).toBe(true)
    await advance(10_000)
    expect(onStep).not.toHaveBeenCalled()
    tour.resume()
    expect(tour.paused.value).toBe(false)
    await advance(600)
    expect(onStep).toHaveBeenCalledTimes(1)
    await advance(1100)
    expect(await tour.done).toBe('finished')
    expect(onStep).toHaveBeenCalledTimes(2)
  })

  it('can be cancelled, which removes the pointer and stops later steps', async () => {
    addGuide('nav-updates')
    const onStep = vi.fn()
    const tour = runTour([{ point: 'nav-updates', tip: 'a', waitMs: 3000 }, { reply: 'never shown' }], { onStep })
    await advance(500)
    expect(pointingSignal.value).not.toBeNull()
    tour.cancel()
    await advance(100)
    expect(await tour.done).toBe('cancelled')
    expect(pointingSignal.value).toBeNull()
    expect(onStep).not.toHaveBeenCalled()
    expect(replies()).toEqual([])
  })

  it('keeps going when a control is not on screen', async () => {
    const tour = runTour([{ point: 'detail-install', waitMs: 100 }, { waitMs: 100 }])
    await advance(4000)
    expect(await tour.done).toBe('finished')
    expect(pointingSignal.value).toBeNull()
  })

  it('does not touch the real assistant: it only writes the chat model', async () => {
    const { api } = await import('../lib/api')
    const tour = runTour([{ type: 'hi', send: true, reply: 'Hello there friend.' }], { typeMs: 5, chunkMs: 5 })
    await advance(3000)
    await tour.done
    expect(Object.values(api).every((f) => (f as ReturnType<typeof vi.fn>).mock.calls.length === 0)).toBe(true)
  })
})
