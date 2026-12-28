import type { SnapshotDiff, SnapshotInfo, SnapshotRestore, SnapshotSettings } from '../lib/api'

/** Three snapshots, newest first: one by hand, one before Upgrade all and the first one. */
export const fakeSnapshots: SnapshotInfo[] = [
  {
    id: '20261227-091500',
    taken: '2026-12-27T09:15:00Z',
    reason: 'manual',
    counts: { formulae: 41, casks: 12, taps: 3, mas: 2, vscode: 5, other: 0 },
    change: { first: false, added: 2, removed: 1, updated: 6 },
    bytes: 5120,
  },
  {
    id: '20261224-180000',
    taken: '2026-12-24T18:00:00Z',
    reason: 'upgradeAll',
    counts: { formulae: 40, casks: 12, taps: 3, mas: 2, vscode: 5, other: 0 },
    change: { first: false, added: 0, removed: 0, updated: 0 },
    bytes: 4980,
  },
  {
    id: '20261220-090000',
    taken: '2026-12-20T09:00:00Z',
    reason: 'auto',
    counts: { formulae: 40, casks: 11, taps: 3, mas: 2, vscode: 5, other: 0 },
    change: { first: true, added: 0, removed: 0, updated: 0 },
    bytes: 4800,
  },
]

export const fakeSnapshotSettings: SnapshotSettings = {
  dir: '/Users/me/Library/Application Support/mead/snapshots',
  auto: true,
  keep: 30,
  default: 30,
  max: 365,
  count: 3,
  bytes: 14900,
}

/** What differs between the oldest snapshot and now. */
export const fakeSnapshotDiff: SnapshotDiff = {
  info: fakeSnapshots[2],
  added: [
    { kind: 'tap', name: 'hashicorp/tap' },
    { kind: 'brew', name: 'ripgrep' },
    { kind: 'cask', name: 'iterm2' },
  ],
  removed: [
    { kind: 'brew', name: 'wget' },
    { kind: 'vscode', name: 'golang.go' },
  ],
  updated: [
    { name: 'git', cask: false, from: '2.50.0', to: '2.52.0' },
    { name: 'firefox', cask: true, from: '140.0', to: '141.0' },
  ],
  same: 52,
}

/** What restoring the oldest snapshot would do: one missing, and two packages added since. */
export const fakeSnapshotRestore: SnapshotRestore = {
  info: fakeSnapshots[2],
  plan: {
    manifest: {
      format: 1,
      app: 'mead',
      appVersion: '3.2.2',
      createdAt: '2026-12-20T09:00:00Z',
      arch: 'arm64',
      hasData: false,
    },
    install: [{ name: 'wget', cask: false, tap: '' }],
    present: [
      { name: 'git', cask: false, tap: '' },
      { name: 'firefox', cask: true, tap: '' },
    ],
    skipped: [],
    tapsToAdd: [],
    tapsPresent: ['hashicorp/tap'],
    other: ['vscode golang.go'],
    differentCpu: false,
    pins: [],
    services: [],
    hasData: false,
    merge: { favorites: 0, tags: 0, notes: 0, notesKept: 0, held: 0, settings: [] },
  },
  extra: [
    { kind: 'brew', name: 'ripgrep' },
    { kind: 'cask', name: 'iterm2' },
  ],
  updated: fakeSnapshotDiff.updated,
}

/** The same, with nothing missing. */
export const fakeSnapshotRestoreDone: SnapshotRestore = {
  ...fakeSnapshotRestore,
  plan: {
    ...fakeSnapshotRestore.plan,
    install: [],
    other: [],
    present: [...fakeSnapshotRestore.plan.present, { name: 'wget', cask: false, tap: '' }],
  },
}
