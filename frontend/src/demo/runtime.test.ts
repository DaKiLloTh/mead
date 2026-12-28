import { describe, expect, it, vi } from 'vitest'
import { methodID } from './backend'
import { Browser, Call, Create, emitEvent, Events, Window } from './runtime'

describe('the demo runtime', () => {
  it('answers a call by method id from the fake backend', async () => {
    const info = (await Call.ByID(methodID('GetSystemInfo'))) as { brewVersion: string }
    expect(info.brewVersion).toContain('Homebrew')
  })

  it('delivers events to listeners until they are removed', async () => {
    const seen = vi.fn()
    const off = Events.On('demo:test', seen)
    emitEvent('demo:test', 1)
    await Events.Emit('demo:test', 2)
    off()
    emitEvent('demo:test', 3)
    expect(seen.mock.calls.map((c) => c[0].data)).toEqual([1, 2])
  })

  it('has the window and browser calls the app makes, and they do nothing', async () => {
    expect(await Window.Name()).toBe('main')
    expect(await Window.IsFullscreen()).toBe(false)
    await Window.SetTitle('x')
    await Window.Close()
    await Window.Get('main').Focus()
    await Browser.OpenURL('https://example.com')
    expect(Create.Events).toEqual({})
  })
})
