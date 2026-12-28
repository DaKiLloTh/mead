import { expect, it } from 'vitest'
import {
  changeParts,
  countParts,
  itemKey,
  keepChoices,
  kindKey,
  noChange,
  packagesOf,
  shortName,
  totalEntries,
} from './snapshots'

const change = (over: Partial<{ first: boolean; added: number; removed: number; updated: number }> = {}) => ({
  first: false,
  added: 0,
  removed: 0,
  updated: 0,
  ...over,
})

it('lists only the parts of a change that are not zero, added first', () => {
  expect(changeParts(change({ added: 2, updated: 1 }))).toEqual([
    { kind: 'added', count: 2 },
    { kind: 'updated', count: 1 },
  ])
  expect(changeParts(change({ removed: 3, added: 1, updated: 9 })).map((p) => p.kind)).toEqual([
    'added',
    'removed',
    'updated',
  ])
  expect(changeParts(change())).toEqual([])
})

it('says a snapshot has no changes only when it is not the first', () => {
  expect(noChange(change())).toBe(true)
  expect(noChange(change({ first: true }))).toBe(false)
  expect(noChange(change({ removed: 1 }))).toBe(false)
})

it('counts what a snapshot lists, leaving out kinds it has none of', () => {
  const c = { formulae: 3, casks: 0, taps: 1, mas: 0, vscode: 2, other: 0 }
  expect(countParts(c)).toEqual([
    ['snapshots.countFormulae', 3],
    ['snapshots.countTaps', 1],
    ['snapshots.countVscode', 2],
  ])
  expect(totalEntries(c)).toBe(6)
  expect(countParts({ formulae: 0, casks: 0, taps: 0, mas: 0, vscode: 0, other: 0 })).toEqual([])
})

it('names each Brewfile kind, and leaves an unknown one to show as it is', () => {
  expect(kindKey('brew')).toBe('snapshots.kindFormula')
  expect(kindKey('mas')).toBe('snapshots.kindMas')
  expect(kindKey('whalebrew')).toBeNull()
})

it('picks out the packages an uninstall could target', () => {
  const items = [
    { kind: 'tap', name: 'a/b' },
    { kind: 'brew', name: 'jq' },
    { kind: 'cask', name: 'iterm2' },
    { kind: 'vscode', name: 'golang.go' },
  ]
  expect(packagesOf(items).map(itemKey)).toEqual(['brew:jq', 'cask:iterm2'])
})

it('uses the short name of a package from a tap', () => {
  expect(shortName('hashicorp/tap/terraform')).toBe('terraform')
  expect(shortName('jq')).toBe('jq')
})

it('offers the usual numbers to keep, and the current one if it is unusual', () => {
  expect(keepChoices(30)).toEqual([5, 10, 30, 60, 100])
  expect(keepChoices(45)).toEqual([5, 10, 30, 45, 60, 100])
  expect(keepChoices(1)).toEqual([1, 5, 10, 30, 60, 100])
})
