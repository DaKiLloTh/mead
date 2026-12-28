import { describe, expect, it, vi } from 'vitest'
import { askBeforeChange, casksOf, findOpenApps, settleOpenApps, type RunningDeps } from './runningApps'
import type { RunningApp } from './api'

const app = (cask: string, name = cask): RunningApp => ({ cask, name, path: `/Applications/${name}.app`, bundleId: '' })

function deps(over: Partial<RunningDeps> = {}) {
  const base = {
    confirm: vi.fn().mockResolvedValue({ ok: true, checked: [], quit: false }),
    quit: vi.fn().mockResolvedValue({ asked: [], stillOpen: [] }),
    stillOpen: vi.fn((names: string[]) => ({ title: 'still open', body: names.join(',') })),
    ...over,
  }
  return base as typeof base & { confirm: ReturnType<typeof vi.fn>; quit: ReturnType<typeof vi.fn> }
}

describe('casksOf', () => {
  it('lists each cask once', () => {
    expect(casksOf([app('a'), app('b'), app('a', 'A2')])).toEqual(['a', 'b'])
    expect(casksOf([])).toEqual([])
  })
})

describe('findOpenApps', () => {
  it('returns what it finds, nothing for null, and nothing when it fails', async () => {
    expect(await findOpenApps(async () => [app('a')])).toEqual([app('a')])
    expect(await findOpenApps(async () => null)).toEqual([])
    expect(await findOpenApps(async () => Promise.reject(new Error('no ps')))).toEqual([])
    expect(
      await findOpenApps(() => {
        throw new Error('not even a promise')
      })
    ).toEqual([])
  })
})

describe('settleOpenApps', () => {
  it('stops when cancelled and quits nothing', async () => {
    const d = deps()
    expect(await settleOpenApps(d, [app('a')], { ok: false, checked: [] })).toBe(false)
    expect(d.quit).not.toHaveBeenCalled()
  })

  it('goes ahead without quitting when the person will quit them', async () => {
    const d = deps()
    expect(await settleOpenApps(d, [app('a')], { ok: true, checked: [], quit: false })).toBe(true)
    expect(d.quit).not.toHaveBeenCalled()
    expect(await settleOpenApps(d, [app('a')], { ok: true, checked: [] })).toBe(true)
  })

  it('asks the apps to quit, by cask, and goes ahead once they are gone', async () => {
    const d = deps()
    const result = await settleOpenApps(d, [app('a'), app('a', 'A2'), app('b')], { ok: true, checked: [], quit: true })
    expect(result).toBe(true)
    expect(d.quit).toHaveBeenCalledExactlyOnceWith(['a', 'b'])
    expect(d.confirm).not.toHaveBeenCalled()
  })

  it('asks whether to go on when an app is still open, naming each once', async () => {
    const d = deps({
      quit: vi.fn().mockResolvedValue({ asked: [], stillOpen: [app('a', 'Alpha'), app('b', 'Alpha')] }),
      confirm: vi.fn().mockResolvedValue({ ok: true, checked: [] }),
    })
    expect(await settleOpenApps(d, [app('a', 'Alpha')], { ok: true, checked: [], quit: true })).toBe(true)
    expect(d.stillOpen).toHaveBeenCalledWith(['Alpha'])
    d.confirm.mockResolvedValue({ ok: false, checked: [] })
    expect(await settleOpenApps(d, [app('a', 'Alpha')], { ok: true, checked: [], quit: true })).toBe(false)
  })

  it('treats every app as still open when asking them to quit fails', async () => {
    const d = deps({
      quit: vi.fn().mockRejectedValue(new Error('refused')),
      confirm: vi.fn().mockResolvedValue({ ok: false, checked: [] }),
    })
    expect(await settleOpenApps(d, [app('a', 'Alpha'), app('b', 'Beta')], { ok: true, checked: [], quit: true })).toBe(
      false
    )
    expect(d.stillOpen).toHaveBeenCalledWith(['Alpha', 'Beta'])
  })

  it('copes with a quit answer that has no list of open apps', async () => {
    const d = deps({ quit: vi.fn().mockResolvedValue('demo-job-1') })
    expect(await settleOpenApps(d, [app('a')], { ok: true, checked: [], quit: true })).toBe(true)
  })
})

describe('askBeforeChange', () => {
  it('asks nothing when no app is open', async () => {
    const d = deps()
    expect(await askBeforeChange(d, async () => [], { title: 'Upgrade?' })).toBe(true)
    expect(d.confirm).not.toHaveBeenCalled()
  })

  it('lists the open apps in the confirm and follows the answer', async () => {
    const d = deps({ confirm: vi.fn().mockResolvedValue({ ok: true, checked: [], quit: true }) })
    expect(await askBeforeChange(d, async () => [app('a')], { title: 'Upgrade a?', body: 'text', danger: true })).toBe(
      true
    )
    expect(d.confirm).toHaveBeenCalledWith({ title: 'Upgrade a?', body: 'text', danger: true, apps: [app('a')] })
    expect(d.quit).toHaveBeenCalledWith(['a'])
    d.confirm.mockResolvedValue({ ok: false, checked: [] })
    expect(await askBeforeChange(d, async () => [app('a')], { title: 'Upgrade a?' })).toBe(false)
  })

  it('goes ahead when it cannot tell what is open', async () => {
    const d = deps()
    expect(await askBeforeChange(d, async () => Promise.reject(new Error('x')), { title: 'Upgrade?' })).toBe(true)
  })
})
