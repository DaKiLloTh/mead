import { describe, expect, it } from 'vitest'
import { daysBetween, excludedPhrase, reasonPhrase, sourceKey, suggestionKey } from './cleanupText'
import type { CleanupSuggestion } from './api'

const DAY = 86_400
const base: CleanupSuggestion = {
  name: 'wget',
  isCask: false,
  desc: '',
  reason: 'unused',
  why: '',
  installedAt: 1_000 * DAY,
  lastUsedAt: 1_200 * DAY,
  lastUsedSource: 'binary',
  leaf: true,
  sizeBytes: 1,
  sizeHuman: '1 B',
}
const now = 1_500 * DAY

describe('reasonPhrase', () => {
  it('counts days idle from the last use', () => {
    expect(reasonPhrase(base, now)).toEqual({ key: 'cleanupSuggestions.reasonUnused', params: { days: 300 } })
    expect(reasonPhrase({ ...base, reason: 'notOpened', isCask: true }, now).params).toEqual({ days: 300 })
  })
  it('counts days since install for never used', () => {
    expect(reasonPhrase({ ...base, reason: 'neverUsed' }, now).params).toEqual({ days: 500 })
    expect(reasonPhrase({ ...base, reason: 'neverOpened' }, now)).toEqual({
      key: 'cleanupSuggestions.reasonNeverOpened',
      params: { days: 500 },
    })
  })
  it('has no days for an orphan, and a fallback for a new reason', () => {
    expect(reasonPhrase({ ...base, reason: 'orphan' }, now).params).toEqual({})
    expect(reasonPhrase({ ...base, reason: 'something' }, now).key).toBe('cleanupSuggestions.reasonOther')
  })
})

it('never counts negative days', () => expect(daysBetween(10 * DAY, 5 * DAY)).toBe(0))

it('says how a last-used time was found, only when there is one', () => {
  expect(sourceKey(base)).toBe('cleanupSuggestions.sourceBinary')
  expect(sourceKey({ ...base, lastUsedSource: 'spotlight' })).toBe('cleanupSuggestions.sourceSpotlight')
  expect(sourceKey({ ...base, lastUsedSource: 'app' })).toBe('cleanupSuggestions.sourceApp')
  expect(sourceKey({ ...base, lastUsedAt: 0 })).toBe('')
  // Never used: the access time is only the install's own.
  expect(sourceKey({ ...base, reason: 'neverUsed' })).toBe('')
  expect(sourceKey({ ...base, reason: 'neverOpened', lastUsedSource: 'app' })).toBe('')
  expect(sourceKey({ ...base, lastUsedSource: 'new' })).toBe('')
})

it('names what a left-out package is held by', () => {
  expect(excludedPhrase({ name: 'a', isCask: false, reason: 'needed', by: ['b', 'c'] })).toEqual({
    key: 'cleanupSuggestions.excludedNeeded',
    params: { by: 'b, c' },
  })
  expect(excludedPhrase({ name: 'a', isCask: false, reason: 'x', by: [] }).key).toBe('cleanupSuggestions.excludedOther')
})

it('keeps a formula and a cask of one name apart', () => {
  expect(suggestionKey({ name: 'x', isCask: true })).not.toBe(suggestionKey({ name: 'x', isCask: false }))
})
