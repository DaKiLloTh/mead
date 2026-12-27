import { describe, expect, it } from 'vitest'
import type { OutdatedPackage, Service, VulnResult } from './api'
import { dashboardUpdates, serviceCounts, vulnerableCount } from './dashboard'

const pkg = (name: string, over = {}) =>
  ({ name, isCask: false, installedVersions: ['1'], currentVersion: '2', pinned: false, ...over }) as OutdatedPackage

describe('dashboardUpdates', () => {
  it('leaves out snoozed packages', () => {
    const { visible, canUpgrade } = dashboardUpdates([pkg('a'), pkg('b')], (name) => name === 'a')
    expect(visible.map((p) => p.name)).toEqual(['b'])
    expect(canUpgrade).toBe(true)
  })

  it('leaves out packages held back by the wait', () => {
    const { visible } = dashboardUpdates([pkg('a', { heldDays: 2 }), pkg('b', { heldDays: 0 })], () => false)
    expect(visible.map((p) => p.name)).toEqual(['b'])
  })

  it('has nothing to upgrade when the rest are pinned', () => {
    const { visible, canUpgrade } = dashboardUpdates([pkg('a'), pkg('b', { pinned: true })], (name) => name === 'a')
    expect(visible).toHaveLength(1)
    expect(canUpgrade).toBe(false)
  })
})

describe('vulnerableCount', () => {
  const result = (open: number, error = '') => ({ open: Array(open).fill({}), error }) as unknown as VulnResult

  it('counts packages, however many vulnerabilities each has', () => {
    expect(vulnerableCount([result(3), result(0), result(1, 'x')])).toBe(2)
    expect(vulnerableCount([result(0)])).toBe(0)
  })

  it('is unknown before a scan and when a clean scan missed some', () => {
    expect(vulnerableCount(null)).toBeNull()
    expect(vulnerableCount([result(0), result(0, 'timed out')])).toBeNull()
  })
})

it('counts running and failed services', () => {
  const services = [
    { status: 'started', running: true },
    { status: 'error', running: false },
    { status: 'none', running: false },
  ] as Service[]
  expect(serviceCounts(services)).toEqual({ running: 1, failed: 1 })
})
