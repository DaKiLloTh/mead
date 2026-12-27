// Pure helpers for Discover and Search's "most installed" sort.

import type { SearchResult } from './api'

export type DiscoverKind = 'all' | 'formula' | 'cask'

/** Install counts as sent by SearchPopularity, keyed "formula:name" or "cask:name". */
export type Popularity = Record<string, number | undefined>

export function popularityKey(r: Pick<SearchResult, 'name' | 'isCask'>): string {
  return `${r.isCask ? 'cask' : 'formula'}:${r.name}`
}

/** Most installed first. Results with no count go last, in their original order. */
export function sortByPopularity<T extends Pick<SearchResult, 'name' | 'isCask'>>(
  results: T[],
  counts: Popularity
): T[] {
  return results
    .map((r, i) => ({ r, i, n: counts[popularityKey(r)] ?? 0 }))
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .map((x) => x.r)
}

export function filterByKind<T extends { isCask: boolean }>(items: T[], kind: DiscoverKind): T[] {
  if (kind === 'formula') return items.filter((r) => !r.isCask)
  if (kind === 'cask') return items.filter((r) => r.isCask)
  return items
}

/** 1234 -> "1.2K", 1500000 -> "1.5M". */
export function formatInstalls(n: number, locale?: string): string {
  return new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(n)
}
