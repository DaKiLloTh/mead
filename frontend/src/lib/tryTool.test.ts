import { describe, expect, it } from 'vitest'
import { MAX_LINES, appendLines, newTryId, outcomeOf, type TryDone } from './tryTool'

const done = (o: Partial<TryDone> = {}): TryDone => ({ id: 'x', success: true, exitCode: 0, wasInstalled: true, ...o })

describe('outcomeOf', () => {
  it('names each way a try can end', () => {
    expect(outcomeOf(done())).toBe('ok')
    expect(outcomeOf(done({ success: false, exitCode: 1 }))).toBe('failed')
    expect(outcomeOf(done({ success: false, exitCode: 127 }))).toBe('notFound')
    expect(outcomeOf(done({ success: false, timedOut: true }))).toBe('timedOut')
    expect(outcomeOf(done({ success: false, truncated: true }))).toBe('tooMuch')
    expect(outcomeOf(done({ success: false, stopped: true }))).toBe('stopped')
    expect(outcomeOf(done({ dryRun: true }))).toBe('dryRun')
  })
})

describe('appendLines', () => {
  it('adds a line without changing the old list', () => {
    const a = ['one']
    const b = appendLines(a, 'two')
    expect(b).toEqual(['one', 'two'])
    expect(a).toEqual(['one'])
  })
  it('keeps the newest MAX_LINES', () => {
    let lines: number[] = []
    for (let i = 0; i < MAX_LINES + 5; i++) lines = appendLines(lines, i)
    expect(lines).toHaveLength(MAX_LINES)
    expect(lines[0]).toBe(5)
    expect(lines.at(-1)).toBe(MAX_LINES + 4)
  })
})

describe('newTryId', () => {
  it('is different each time and fits what Go accepts', () => {
    const a = newTryId()
    expect(a).toMatch(/^[A-Za-z0-9-]{8,64}$/)
    expect(newTryId()).not.toBe(a)
  })
})
