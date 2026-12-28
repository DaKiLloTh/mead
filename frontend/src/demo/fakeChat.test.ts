import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ask, cancel, chat, demoAgent, start, stop } from './fakeChat'
import { emitEvent } from './runtime'

vi.mock('./runtime', () => ({ emitEvent: vi.fn() }))

beforeEach(() => {
  vi.useFakeTimers()
  stop()
  vi.mocked(emitEvent).mockClear()
})

describe('the demo Meadow', () => {
  it('has one agent, off until started, then ready', () => {
    expect(demoAgent.id).toBe('demo')
    expect(chat().state).toBe('off')
    start()
    expect(chat()).toMatchObject({ state: 'ready', agent: 'demo' })
    start()
    expect(chat().events).toHaveLength(1)
  })

  it('answers a question about updates with a canned reply, then is ready again', () => {
    start()
    ask('How do I update everything?')
    expect(chat().state).toBe('busy')
    vi.runAllTimers()
    const c = chat()
    expect(c.state).toBe('ready')
    expect(c.events.map((e) => e.type)).toContain('done')
    const reply = c.events
      .filter((e) => e.type === 'message')
      .map((e) => e.text)
      .join('')
    expect(reply).toContain('Upgrade all')
    // Sequence numbers rise by one, so the panel never sees a gap.
    expect(c.events.map((e) => e.seq)).toEqual(c.events.map((_, i) => i + 1))
    expect(vi.mocked(emitEvent).mock.calls.every((c) => c[0] === 'assistant:event')).toBe(true)
  })

  it('answers about security, and says what it can do for anything else', () => {
    start()
    ask('Is anything vulnerable?')
    vi.runAllTimers()
    expect(
      chat()
        .events.filter((e) => e.type === 'message')
        .map((e) => e.text)
        .join('')
    ).toContain('openssl@3')
    ask('what is the weather')
    vi.runAllTimers()
    expect(
      chat()
        .events.filter((e) => e.type === 'message')
        .map((e) => e.text)
        .join('')
    ).toContain('This is a demo')
  })

  it('stops an answer on cancel', () => {
    start()
    ask('update')
    cancel()
    vi.runAllTimers()
    const c = chat()
    expect(c.state).toBe('ready')
    expect(c.events.at(-2)).toMatchObject({ type: 'done', stopReason: 'cancelled' })
  })
})
