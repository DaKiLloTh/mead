import type { CleanupExclusion, CleanupSuggestion } from './api'

const DAY = 86_400

/** Whole days between two Unix times, never negative. */
export function daysBetween(from: number, to: number): number {
  return Math.max(0, Math.floor((to - from) / DAY))
}

export interface Phrase {
  key: string
  params: Record<string, unknown>
}

/**
 * The sentence for why a package is suggested. "Days" are counted from when the
 * report was made, so the text matches the evidence it was built from.
 */
export function reasonPhrase(s: CleanupSuggestion, now: number): Phrase {
  switch (s.reason) {
    case 'orphan':
      return { key: 'cleanupSuggestions.reasonOrphan', params: {} }
    case 'neverUsed':
      return { key: 'cleanupSuggestions.reasonNeverUsed', params: { days: daysBetween(s.installedAt, now) } }
    case 'neverOpened':
      return { key: 'cleanupSuggestions.reasonNeverOpened', params: { days: daysBetween(s.installedAt, now) } }
    case 'notOpened':
      return { key: 'cleanupSuggestions.reasonNotOpened', params: { days: daysBetween(s.lastUsedAt, now) } }
    case 'unused':
      return { key: 'cleanupSuggestions.reasonUnused', params: { days: daysBetween(s.lastUsedAt, now) } }
    default:
      return { key: 'cleanupSuggestions.reasonOther', params: {} }
  }
}

const SOURCES: Record<string, string> = {
  binary: 'cleanupSuggestions.sourceBinary',
  spotlight: 'cleanupSuggestions.sourceSpotlight',
  app: 'cleanupSuggestions.sourceApp',
}

/**
 * The translation key for how a last-used time was found, or '' when there's none to show. A package that
 * was never used has no last use: the time is only the install touching its files.
 */
export function sourceKey(s: CleanupSuggestion): string {
  if (s.reason === 'neverUsed' || s.reason === 'neverOpened') return ''
  return s.lastUsedAt > 0 ? (SOURCES[s.lastUsedSource] ?? '') : ''
}

const EXCLUDED: Record<string, string> = {
  pinned: 'cleanupSuggestions.excludedPinned',
  needed: 'cleanupSuggestions.excludedNeeded',
  brewfile: 'cleanupSuggestions.excludedBrewfile',
  favorite: 'cleanupSuggestions.excludedFavorite',
  service: 'cleanupSuggestions.excludedService',
}

export function excludedPhrase(e: CleanupExclusion): Phrase {
  return { key: EXCLUDED[e.reason] ?? 'cleanupSuggestions.excludedOther', params: { by: (e.by ?? []).join(', ') } }
}

/** Packages that are in the list with this key, so a formula and a cask of one name stay apart. */
export const suggestionKey = (s: { name: string; isCask: boolean }) => `${s.isCask ? 'c' : 'f'}:${s.name}`
