import type { HistoryEntry } from './api'

/** An upgrade of one formula that mead saw the versions of, so the version before it can be offered. */
export type RecordedUpgrade = HistoryEntry & { from: string; to: string }

const isRecorded = (e: HistoryEntry): e is RecordedUpgrade =>
  e.action === 'upgrade' && e.success && !e.isCask && !!e.from && !!e.to

/** The latest upgrade of each formula with versions mead recorded, keyed by history index. Older upgrades of the same formula aren't offered. */
export function upgradeIndexes(history: HistoryEntry[]): Set<number> {
  const seen = new Set<string>()
  const out = new Set<number>()
  for (let i = history.length - 1; i >= 0; i--) {
    const e = history[i]
    if (e.action !== 'upgrade' || e.isCask || seen.has(e.name)) continue
    seen.add(e.name)
    if (isRecorded(e)) out.add(i)
  }
  return out
}

/** The latest upgrade of a formula, if it can be undone. */
export function lastUpgrade(history: HistoryEntry[], name: string): RecordedUpgrade | null {
  for (let i = history.length - 1; i >= 0; i--) {
    const e = history[i]
    if (e.name !== name || e.isCask || e.action !== 'upgrade') continue
    return isRecorded(e) ? e : null
  }
  return null
}

/** Whether History has a cask upgrade, which Homebrew can't roll back. */
export const hasCaskUpgrade = (history: HistoryEntry[]) =>
  history.some((e) => e.action === 'upgrade' && e.isCask && e.success)
