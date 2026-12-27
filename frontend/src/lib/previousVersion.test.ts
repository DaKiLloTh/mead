import { expect, it } from 'vitest'
import type { HistoryEntry } from './api'
import { hasCaskUpgrade, lastUpgrade, upgradeIndexes } from './previousVersion'

const up = (name: string, from = '1', to = '2', extra: Partial<HistoryEntry> = {}): HistoryEntry => ({
  time: 't',
  action: 'upgrade',
  name,
  isCask: false,
  success: true,
  from,
  to,
  ...extra,
})

it('offers the previous version only on the latest upgrade of each formula', () => {
  const h = [up('jq', '1', '2'), up('wget'), up('jq', '2', '3')]
  expect([...upgradeIndexes(h)].sort()).toEqual([1, 2])
})

it('skips failed upgrades, casks, bulk upgrades and ones with no versions', () => {
  const h = [
    up('a', '1', '2', { success: false }),
    up('b', '1', '2', { isCask: true }),
    up('all packages', '', ''),
    up('c', '', ''),
    { time: 't', action: 'install', name: 'd', isCask: false, success: true },
  ]
  expect(upgradeIndexes(h).size).toBe(0)
})

it('does not offer an older upgrade once a newer one has no versions', () => {
  expect(upgradeIndexes([up('jq'), up('jq', '', '')]).size).toBe(0)
  expect(lastUpgrade([up('jq'), up('jq', '', '')], 'jq')).toBeNull()
})

it('finds the latest upgrade of one formula', () => {
  const h = [up('jq', '1', '2'), up('wget', '5', '6'), up('jq', '2', '3')]
  expect(lastUpgrade(h, 'jq')?.from).toBe('2')
  expect(lastUpgrade(h, 'nope')).toBeNull()
  expect(lastUpgrade([], 'jq')).toBeNull()
})

it('notices a cask upgrade', () => {
  expect(hasCaskUpgrade([up('firefox', '', '', { isCask: true })])).toBe(true)
  expect(hasCaskUpgrade([up('firefox', '', '', { isCask: true, success: false })])).toBe(false)
  expect(hasCaskUpgrade([up('jq')])).toBe(false)
})
