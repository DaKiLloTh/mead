import { describe, expect, it } from 'vitest'
import {
  asState,
  emptyChat,
  lastIsBad,
  parseBlocks,
  parseInline,
  reduceAll,
  reduceChat,
  type ChatEvent,
} from './assistantChat'

const ev = (seq: number, e: Omit<ChatEvent, 'seq'>): ChatEvent => ({ seq, ...e })

describe('reduceChat', () => {
  it('shows what the user sent', () => {
    const m = reduceChat(emptyChat, ev(1, { type: 'user', text: 'hello' }))
    expect(m.items).toEqual([{ kind: 'user', id: 'e1', text: 'hello' }])
    expect(m.seq).toBe(1)
  })

  it('appends reply chunks to the reply in progress', () => {
    const m = reduceAll([
      ev(1, { type: 'user', text: 'hi' }),
      ev(2, { type: 'message', text: 'Hel' }),
      ev(3, { type: 'message', text: 'lo' }),
    ])
    expect(m.items).toHaveLength(2)
    expect(m.items[1]).toMatchObject({ kind: 'reply', text: 'Hello' })
  })

  it('starts a new reply after a user message and after a tool call', () => {
    const m = reduceAll([
      ev(1, { type: 'message', text: 'a' }),
      ev(2, { type: 'tool', tool: { id: 't', title: 'search', status: 'pending' } }),
      ev(3, { type: 'message', text: 'b' }),
      ev(4, { type: 'done', stopReason: 'end_turn' }),
      ev(5, { type: 'user', text: 'again' }),
      ev(6, { type: 'message', text: 'c' }),
    ])
    expect(m.items.map((i) => i.kind)).toEqual(['reply', 'tool', 'reply', 'user', 'reply'])
  })

  it('keeps thoughts apart from replies', () => {
    const m = reduceAll([
      ev(1, { type: 'thought', text: 'hmm ' }),
      ev(2, { type: 'thought', text: 'ok' }),
      ev(3, { type: 'message', text: 'answer' }),
    ])
    expect(m.items.map((i) => i.kind)).toEqual(['thought', 'reply'])
    expect(m.items[0]).toMatchObject({ text: 'hmm ok' })
  })

  it('replaces a tool call with the same id, in place', () => {
    const m = reduceAll([
      ev(1, { type: 'tool', tool: { id: 'a', title: 'search wget', status: 'pending' } }),
      ev(2, { type: 'tool', tool: { id: 'b', title: 'other', status: 'pending' } }),
      ev(3, { type: 'tool', tool: { id: 'a', title: 'search wget', status: 'completed' } }),
    ])
    expect(m.items).toHaveLength(2)
    expect(m.items[0]).toMatchObject({ kind: 'tool', tool: { id: 'a', status: 'completed' } })
  })

  it('ignores a tool event without a tool', () => {
    expect(reduceChat(emptyChat, ev(1, { type: 'tool' })).items).toEqual([])
  })

  it('replaces the plan', () => {
    const m = reduceAll([
      ev(1, { type: 'plan', plan: [{ content: 'one', status: 'pending' }] }),
      ev(2, { type: 'message', text: 'x' }),
      ev(3, {
        type: 'plan',
        plan: [
          { content: 'one', status: 'completed' },
          { content: 'two', status: 'in_progress' },
        ],
      }),
    ])
    const plans = m.items.filter((i) => i.kind === 'plan')
    expect(plans).toHaveLength(1)
    expect(plans[0]).toMatchObject({ entries: [{ status: 'completed' }, { status: 'in_progress' }] })
  })

  it('shows refused and permission events as notices', () => {
    const m = reduceAll([
      ev(1, { type: 'refused', method: 'fs/read_text_file', text: 'Asked to read /etc/hosts' }),
      ev(2, { type: 'permission', decision: 'refused', text: 'Asked to use Run rm -rf /' }),
      ev(3, { type: 'permission', decision: 'allowed', text: 'Asked to use mead install' }),
    ])
    expect(m.items).toMatchObject([
      { kind: 'notice', decision: 'refused', method: 'fs/read_text_file' },
      { kind: 'notice', decision: 'refused' },
      { kind: 'notice', decision: 'allowed' },
    ])
  })

  it('ends the busy state on done, and says why when it was not a normal end', () => {
    let m = reduceAll([ev(1, { type: 'state', state: 'busy' })])
    expect(m.state).toBe('busy')
    m = reduceChat(m, ev(2, { type: 'done', stopReason: 'end_turn' }))
    expect(m.state).toBe('ready')
    expect(m.items).toEqual([])
    m = reduceChat({ ...m, state: 'busy' }, ev(3, { type: 'done', stopReason: 'cancelled' }))
    expect(m.state).toBe('ready')
    expect(m.items).toMatchObject([{ kind: 'end', reason: 'cancelled' }])
  })

  it('done does not turn an off chat back on', () => {
    expect(reduceChat(emptyChat, ev(1, { type: 'done' })).state).toBe('off')
  })

  it('records errors and follows state changes', () => {
    const m = reduceAll([
      ev(1, { type: 'state', state: 'starting' }),
      ev(2, { type: 'error', text: 'sign in first' }),
      ev(3, { type: 'state', state: 'off' }),
    ])
    expect(m.state).toBe('off')
    expect(m.items).toMatchObject([{ kind: 'error', text: 'sign in first' }])
  })

  it('drops events it has already seen', () => {
    const m = reduceAll([ev(1, { type: 'message', text: 'a' }), ev(2, { type: 'message', text: 'b' })])
    expect(reduceChat(m, ev(2, { type: 'message', text: 'b' }))).toBe(m)
    expect(reduceChat(m, ev(1, { type: 'message', text: 'a' }))).toBe(m)
  })

  it('moves past an event it does not know', () => {
    const m = reduceChat(emptyChat, { seq: 4, type: 'whatever' as ChatEvent['type'] })
    expect(m.seq).toBe(4)
    expect(m.items).toEqual([])
  })

  it('treats an unknown state as off', () => {
    expect(asState('ready')).toBe('ready')
    expect(asState('nope')).toBe('off')
    expect(asState(undefined)).toBe('off')
  })
})

describe('lastIsBad', () => {
  it('is true after an error or a refusal, false otherwise', () => {
    expect(lastIsBad([])).toBe(false)
    expect(lastIsBad(reduceAll([ev(1, { type: 'error', text: 'x' })]).items)).toBe(true)
    expect(lastIsBad(reduceAll([ev(1, { type: 'refused', text: 'x' })]).items)).toBe(true)
    expect(lastIsBad(reduceAll([ev(1, { type: 'permission', decision: 'allowed', text: 'x' })]).items)).toBe(false)
    expect(lastIsBad(reduceAll([ev(1, { type: 'message', text: 'x' })]).items)).toBe(false)
  })
})

describe('parseBlocks', () => {
  it('splits paragraphs and joins wrapped lines', () => {
    expect(parseBlocks('one\ntwo\n\nthree')).toEqual([
      { type: 'p', text: 'one two' },
      { type: 'p', text: 'three' },
    ])
  })

  it('reads bullet and numbered lists', () => {
    expect(parseBlocks('- a\n* b\n\n1. c\n2) d')).toEqual([
      { type: 'ul', items: ['a', 'b'] },
      { type: 'ol', items: ['c', 'd'] },
    ])
  })

  it('reads fenced code, even when it is not closed', () => {
    expect(parseBlocks('before\n```sh\nbrew install wget\n```\nafter')).toEqual([
      { type: 'p', text: 'before' },
      { type: 'code', text: 'brew install wget' },
      { type: 'p', text: 'after' },
    ])
    expect(parseBlocks('```\nopen')).toEqual([{ type: 'code', text: 'open' }])
  })

  it('leaves HTML as plain text', () => {
    expect(parseBlocks('<img src=x onerror=alert(1)>')).toEqual([{ type: 'p', text: '<img src=x onerror=alert(1)>' }])
  })
})

describe('parseInline', () => {
  it('finds code and bold', () => {
    expect(parseInline('use `wget` for **files** ok')).toEqual([
      { type: 'text', text: 'use ' },
      { type: 'code', text: 'wget' },
      { type: 'text', text: ' for ' },
      { type: 'bold', text: 'files' },
      { type: 'text', text: ' ok' },
    ])
  })
})
