import { describe, expect, it } from 'vitest'
import { clock, progressParts, stepLabel, type JobProgress } from './jobProgress'

// A tiny translator: the key, with its values after it.
const t = ((key: string, o?: Record<string, unknown>) =>
  o ? `${key}(${Object.values(o).join(',')})` : key) as unknown as Parameters<typeof stepLabel>[0]

describe('clock', () => {
  it('counts minutes and seconds, then hours', () => {
    expect(clock(0)).toBe('0:00')
    expect(clock(65_000)).toBe('1:05')
    expect(clock(3_725_000)).toBe('1:02:05')
    expect(clock(-5)).toBe('0:00')
  })
})

describe('progressParts', () => {
  it('names the step, package, count, percent, speed and time', () => {
    const p: JobProgress = {
      step: 'downloading',
      package: 'ripgrep',
      index: 3,
      total: 12,
      percent: 45,
      speed: 3_500_000,
    }
    expect(progressParts(t, p, 83_000)).toEqual([
      'jobProgress.steps.downloading',
      'ripgrep',
      'jobProgress.counter(3,12)',
      'jobProgress.percent(45)',
      'jobProgress.speed(3.5 MB)',
      'jobProgress.elapsed(1:23)',
    ])
  })

  it('leaves out the time until it is known', () => {
    expect(progressParts(t, { step: 'pouring', percent: -1 }, undefined)).toEqual(['jobProgress.steps.pouring'])
  })

  it('leaves out what brew did not say', () => {
    expect(progressParts(t, { step: 'pouring', percent: -1 }, 0)).toEqual([
      'jobProgress.steps.pouring',
      'jobProgress.elapsed(0:00)',
    ])
  })

  it('shows nothing for a step this build does not know, or no progress at all', () => {
    expect(progressParts(t, { step: 'frobnicating', percent: -1 }, 0)).toEqual([])
    expect(progressParts(t, { percent: -1 }, 0)).toEqual([])
    expect(progressParts(t, undefined, 0)).toEqual([])
    expect(stepLabel(t, undefined)).toBe('')
  })

  it('knows every step the Go parser can print', async () => {
    const { readFileSync } = await import('node:fs')
    const go = readFileSync(new URL('../../../internal/jobs/progress.go', import.meta.url), 'utf8')
    const steps = new Set([...go.matchAll(/stepTo\("(\w+)"/g)].map((m) => m[1]))
    expect(steps.size).toBeGreaterThanOrEqual(10)
    for (const step of steps) expect(stepLabel(t, { step, percent: -1 }), step).not.toBe('')
  })
})
