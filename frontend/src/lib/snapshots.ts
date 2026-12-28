import type { SnapshotInfo, SnapshotItem } from './api'

/** One part of "what changed since the snapshot before": a count and which kind it is. */
export interface ChangePart {
  kind: 'added' | 'removed' | 'updated'
  count: number
}

/** The non-zero parts of a snapshot's change, in the order they are shown. */
export function changeParts(change: SnapshotInfo['change']): ChangePart[] {
  return (
    [
      { kind: 'added', count: change.added },
      { kind: 'removed', count: change.removed },
      { kind: 'updated', count: change.updated },
    ] as ChangePart[]
  ).filter((p) => p.count > 0)
}

/** True when nothing differs from the snapshot before (and it is not the first). */
export function noChange(change: SnapshotInfo['change']): boolean {
  return !change.first && changeParts(change).length === 0
}

/** How many entries a snapshot lists, of every kind. */
export function totalEntries(c: SnapshotInfo['counts']): number {
  return c.formulae + c.casks + c.taps + c.mas + c.vscode + c.other
}

/** The count line's parts: [translation key, count] for each kind the snapshot has. */
export function countParts(c: SnapshotInfo['counts']): [string, number][] {
  const all: [string, number][] = [
    ['snapshots.countFormulae', c.formulae],
    ['snapshots.countCasks', c.casks],
    ['snapshots.countTaps', c.taps],
    ['snapshots.countMas', c.mas],
    ['snapshots.countVscode', c.vscode],
    ['snapshots.countOther', c.other],
  ]
  return all.filter(([, n]) => n > 0)
}

/** The Brewfile keyword in words people know. */
export const KIND_KEYS: Record<string, string> = {
  tap: 'snapshots.kindTap',
  brew: 'snapshots.kindFormula',
  cask: 'snapshots.kindCask',
  mas: 'snapshots.kindMas',
  vscode: 'snapshots.kindVscode',
}

/** The translation key for a kind, or the Brewfile keyword for one mead doesn't name. */
export function kindKey(kind: string): string | null {
  return KIND_KEYS[kind] ?? null
}

/** The formulae and casks among items: what an uninstall could target. */
export function packagesOf(items: SnapshotItem[]): SnapshotItem[] {
  return items.filter((i) => i.kind === 'brew' || i.kind === 'cask')
}

/** The short name of a package as uninstall wants it: no tap prefix. */
export function shortName(name: string): string {
  return name.split('/').pop() ?? name
}

/** The key a row of items is told apart by. */
export function itemKey(i: SnapshotItem): string {
  return `${i.kind}:${i.name}`
}

/** The names of the reasons a snapshot was taken, as translation keys. */
export const REASON_KEYS: Record<string, string> = {
  manual: 'snapshots.reasonManual',
  auto: 'snapshots.reasonAuto',
  upgradeAll: 'snapshots.reasonUpgradeAll',
}

/** The choices for how many to keep. */
export const KEEP_CHOICES = [5, 10, 30, 60, 100]

/** The choices, with the current value added if it isn't one of them. */
export function keepChoices(current: number): number[] {
  return KEEP_CHOICES.includes(current) ? KEEP_CHOICES : [...KEEP_CHOICES, current].sort((a, b) => a - b)
}
