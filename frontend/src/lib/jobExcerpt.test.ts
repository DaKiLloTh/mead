import { describe, expect, it } from 'vitest'
import { failedJobDetail } from './jobExcerpt'

const job = (n: number, extra = {}) => ({
  title: 'Upgrade wget',
  status: 'error',
  exitCode: 1,
  lines: Array.from({ length: n }, (_, i) => ({ text: `line ${i}` })),
  ...extra,
})

describe('failedJobDetail', () => {
  it('names the job, how it ended and its output', () => {
    const d = failedJobDetail(job(2))
    expect(d).toContain('failed job: Upgrade wget')
    expect(d).toContain('exit code: 1')
    expect(d).toContain('output:\nline 0\nline 1')
  })

  it('keeps only the last lines of a long log', () => {
    const d = failedJobDetail(job(100))
    expect(d).toContain('last 25 lines of output:')
    expect(d).toContain('line 99')
    expect(d).not.toContain('line 74\n')
    expect(d).toContain('line 75')
  })

  it('drops colour codes and blank lines, and cuts a very long line', () => {
    const d = failedJobDetail(
      job(0, { lines: [{ text: '\x1b[31mError:\x1b[0m boom' }, { text: '   ' }, { text: 'x'.repeat(500) }] })
    )
    expect(d).toContain('Error: boom')
    expect(d).not.toContain('\x1b')
    expect(d.split('\n').every((l) => l.length <= 200)).toBe(true)
    expect(d).toContain('…')
  })

  it('says when the exit code is unknown and includes an error', () => {
    const d = failedJobDetail(job(0, { exitCode: undefined, error: 'cancelled' }))
    expect(d).toContain('exit code: unknown')
    expect(d).toContain('error: cancelled')
  })
})
