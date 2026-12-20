import { describe, expect, it } from 'vitest'
import type { OutdatedPackage, VulnResult, Vulnerability } from './api'
import { bySeverity, clearedPackages, compareAffected, mergeRescan, vulnUpgrade } from './vulnUpgrades'

const result = (name: string, open = 1, over = {}) =>
  ({
    name,
    isCask: false,
    version: '1.0',
    open: Array(open).fill({ id: 'CVE-1' }),
    patched: [],
    skipped: false,
    ...over,
  }) as unknown as VulnResult
const outdated = (name: string, over = {}) =>
  ({
    name,
    isCask: false,
    installedVersions: ['1.0'],
    currentVersion: '1.1',
    pinned: false,
    ...over,
  }) as OutdatedPackage
const never = () => false

describe('vulnUpgrade', () => {
  it('finds the new version', () => {
    expect(vulnUpgrade(result('curl'), [outdated('curl')], never)).toEqual({
      state: 'available',
      name: 'curl',
      version: '1.1',
    })
  })

  it('matches a tap formula and returns its full name', () => {
    expect(vulnUpgrade(result('terraform'), [outdated('hashicorp/tap/terraform')], never)).toMatchObject({
      name: 'hashicorp/tap/terraform',
    })
  })

  it('ignores a cask of the same name, and names that only end the same', () => {
    const list = [outdated('curl', { isCask: true }), outdated('libcurl')]
    expect(vulnUpgrade(result('curl'), list, never)).toEqual({ state: 'none' })
  })

  it('tells snoozed and pinned apart, pinned first', () => {
    expect(vulnUpgrade(result('curl'), [outdated('curl')], () => true).state).toBe('snoozed')
    expect(vulnUpgrade(result('curl'), [outdated('curl', { pinned: true })], () => true).state).toBe('pinned')
  })

  it("doesn't claim there's no update before the list has loaded", () => {
    expect(vulnUpgrade(result('curl'), null, never)).toEqual({ state: 'unknown' })
  })
})

describe('after an upgrade', () => {
  const before = [result('curl'), result('git'), result('jq', 0)]

  it('replaces what was scanned again and reports what is clear', () => {
    const now = mergeRescan(before, [result('curl', 0, { version: '1.1' }), result('git', 2)])
    expect(now.map((r) => [r.name, r.version, r.open.length])).toEqual([
      ['curl', '1.1', 0],
      ['git', '1.0', 2],
      ['jq', '1.0', 0],
    ])
    expect(clearedPackages(before, now)).toEqual(['curl'])
  })

  it('keeps the old result when the second scan failed or skipped the package', () => {
    const now = mergeRescan(before, [result('curl', 0, { error: 'offline' }), result('git', 0, { skipped: true })])
    expect(now).toEqual(before)
    expect(clearedPackages(before, now)).toEqual([])
  })
})

describe('order', () => {
  const vulns = (...severities: string[]) => severities.map((severity) => ({ id: severity, severity }) as Vulnerability)

  it('puts the worst advisories first and unknown ones last', () => {
    const before = vulns('unknown', 'low', 'critical', 'high')
    expect(bySeverity(before).map((v) => v.id)).toEqual(['critical', 'high', 'low', 'unknown'])
    expect(before[0].id).toBe('unknown')
  })

  it('puts packages with an update first, then the worst', () => {
    const upgrade = (state: string) => ({ state, name: '', version: '' }) as ReturnType<typeof vulnUpgrade>
    const rows = [
      { name: 'stuck-critical', open: vulns('critical'), upgrade: upgrade('none') },
      { name: 'pinned', open: vulns('high'), upgrade: upgrade('pinned') },
      { name: 'low', open: vulns('low'), upgrade: upgrade('available') },
      { name: 'high', open: vulns('unknown', 'high'), upgrade: upgrade('available') },
      { name: 'stuck-medium', open: vulns('medium'), upgrade: upgrade('none') },
    ]
    expect(rows.sort(compareAffected).map((r) => r.name)).toEqual([
      'high',
      'low',
      'pinned',
      'stuck-critical',
      'stuck-medium',
    ])
  })
})
