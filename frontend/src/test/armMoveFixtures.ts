import type { ArmMoveReport, VersionManager } from '../lib/api'

const empty: ArmMoveReport = {
  applicable: true,
  detected: false,
  prefix: '/usr/local',
  formulae: [],
  casks: [],
  taps: [],
  dependencies: 0,
  brewfile: '',
  brew: '/opt/homebrew/bin/brew',
  brewPrefix: '/opt/homebrew',
  pathBrew: '/opt/homebrew/bin/brew',
  nativePrefix: '/opt/homebrew',
  ready: true,
  usingIntel: false,
  terminalIntel: false,
  plan: null,
  bottles: [],
  buildFromSource: 0,
  commands: [],
  shellRemove: [],
  shellAdd: { line: '', file: '', present: false },
}

/** An Apple Silicon Mac with nothing to move. */
export const armNothing: ArmMoveReport = empty
/** An Intel Mac, where the card never shows. */
export const armIntelMac: ArmMoveReport = { ...empty, applicable: false }

const uninstall =
  '/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/uninstall.sh)" -- --path=/usr/local'

/** An Intel Homebrew in /usr/local, with mead using the Apple Silicon one. */
export const armReady: ArmMoveReport = {
  ...empty,
  detected: true,
  formulae: [
    { name: 'wget', version: '1.24.5', tap: 'homebrew/core', onRequest: true, built: false },
    { name: 'jq', version: '1.7.1', tap: 'homebrew/core', onRequest: true, built: false },
    { name: 'terraform', version: '1.5.7', tap: 'hashicorp/tap', onRequest: true, built: true },
    { name: 'ffmpeg', version: '7.1', tap: 'homebrew/core', onRequest: true, built: false },
    { name: 'libidn2', version: '2.3.7', tap: 'homebrew/core', onRequest: false, built: false },
  ],
  casks: [
    { name: 'firefox', version: '140.0' },
    { name: 'iterm2', version: '3.5.0' },
  ],
  taps: ['hashicorp/tap'],
  dependencies: 1,
  brewfile:
    'tap "hashicorp/tap"\nbrew "ffmpeg"\nbrew "jq"\nbrew "wget"\nbrew "hashicorp/tap/terraform"\ncask "firefox"\ncask "iterm2"\n',
  pathBrew: '/usr/local/bin/brew',
  terminalIntel: true,
  plan: {
    manifest: {
      format: 1,
      app: 'mead',
      appVersion: '3.4.0',
      createdAt: '2026-12-28T10:00:00Z',
      arch: 'x86_64',
      hasData: false,
    },
    install: [
      { name: 'jq', cask: false, tap: '' },
      { name: 'ffmpeg', cask: false, tap: '' },
      { name: 'hashicorp/tap/terraform', cask: false, tap: 'hashicorp/tap' },
      { name: 'firefox', cask: true, tap: '' },
    ],
    present: [{ name: 'wget', cask: false, tap: '' }],
    skipped: [{ name: 'intel-only-app', cask: true, tap: '', reason: 'intelOnly' }],
    tapsToAdd: ['hashicorp/tap'],
    tapsPresent: [],
    other: [],
    differentCpu: true,
    pins: [],
    services: [],
    hasData: false,
    merge: { favorites: 0, tags: 0, notes: 0, notesKept: 0, held: 0, settings: [] },
  },
  bottles: [
    { name: 'jq', state: 'bottle' },
    { name: 'ffmpeg', state: 'source' },
  ],
  buildFromSource: 1,
  commands: [
    { kind: 'uninstallPreview', text: uninstall + ' --dry-run' },
    { kind: 'uninstall', text: uninstall },
  ],
  shellRemove: [{ file: '/Users/me/.zprofile', number: 3, text: 'eval "$(/usr/local/bin/brew shellenv)"' }],
  shellAdd: { line: 'eval "$(/opt/homebrew/bin/brew shellenv)"', file: '~/.zprofile', present: false },
}

/** The same Mac, but mead is using the Intel Homebrew (nothing at /opt/homebrew yet). */
export const armNotReady: ArmMoveReport = {
  ...armReady,
  brew: '/usr/local/bin/brew',
  brewPrefix: '/usr/local',
  ready: false,
  usingIntel: true,
  plan: null,
  bottles: [],
  buildFromSource: 0,
  commands: [
    {
      kind: 'installBrew',
      text: '/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"',
    },
    ...armReady.commands,
  ],
}

/** Everything the Intel one has is already here. */
export const armAllHere: ArmMoveReport = {
  ...armReady,
  plan: { ...armReady.plan!, install: [], present: armReady.plan!.install, skipped: [], tapsToAdd: [] },
}

export const armPreview = {
  items: [],
  download: { bytes: 215000000, human: '215 MB', known: 3, unknown: 0 },
  onDisk: { bytes: 640000000, human: '640 MB', known: 3, unknown: 0 },
}

/** nodenv with Node 22 linked, Node 24 not, and a broken link; pyenv all synced; rbenv missing. */
export const fakeManagers: VersionManager[] = [
  {
    id: 'nodenv',
    command: 'nodenv-sync',
    language: 'Node',
    installed: true,
    available: true,
    root: '/Users/me/.nodenv',
    versions: '/Users/me/.nodenv/versions',
    kegs: [
      { formula: 'node@22', version: '22.11.0', link: '22.11.0', state: 'synced' },
      { formula: 'node', version: '24.2.0', link: '24.2.0', state: 'notSynced' },
    ],
    links: [
      { name: '22.11.0', target: '/opt/homebrew/Cellar/node@22/22.11.0', broken: false },
      { name: '20.18.0', target: '/opt/homebrew/Cellar/node@20/20.18.0', broken: true },
    ],
    broken: 1,
    needsSync: true,
  },
  {
    id: 'pyenv',
    command: 'pyenv-sync',
    language: 'Python',
    installed: true,
    available: true,
    root: '/Users/me/.pyenv',
    versions: '/Users/me/.pyenv/versions',
    kegs: [{ formula: 'python@3.13', version: '3.13.1', link: '3.13.1', state: 'synced' }],
    links: [{ name: '3.13.1', target: '/opt/homebrew/Cellar/python@3.13/3.13.1', broken: false }],
    broken: 0,
    needsSync: false,
  },
  {
    id: 'rbenv',
    command: 'rbenv-sync',
    language: 'Ruby',
    installed: false,
    available: true,
    root: '/Users/me/.rbenv',
    versions: '/Users/me/.rbenv/versions',
    kegs: [],
    links: [],
    broken: 0,
    needsSync: false,
  },
]
