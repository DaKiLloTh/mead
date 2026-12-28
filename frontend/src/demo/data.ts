// Made-up data for the website demo. Nothing here comes from a real Mac: the packages, versions,
// vulnerabilities and services are invented, and so is the person.
import type { BrewPackage, OutdatedPackage, Service, VulnResult } from '../lib/api'

type Seed = Partial<BrewPackage> & { name: string; desc: string; version: string }

function pkg(isCask: boolean, seed: Seed): BrewPackage {
  return {
    fullName: seed.name,
    isCask,
    tap: isCask ? 'homebrew/cask' : 'homebrew/core',
    homepage: `https://example.com/${seed.name}`,
    license: 'MIT',
    installedVersion: seed.version,
    installed: true,
    outdated: false,
    pinned: false,
    deprecated: false,
    disabled: false,
    kegOnly: false,
    kegOnlyByMacos: false,
    caveats: '',
    dependencies: isCask ? [] : ['openssl@3'],
    installedOnRequest: true,
    installedAsDependency: false,
    autoUpdates: false,
    artifacts: [],
    appPaths: [],
    linked: true,
    renamedFrom: '',
    conflictsWith: [],
    otherVersions: [],
    zapTrashPaths: [],
    hasSetup: false,
    ...seed,
  } as BrewPackage
}

const formula = (name: string, desc: string, version: string, extra: Partial<BrewPackage> = {}) =>
  pkg(false, { name, desc, version, installedVersion: version, ...extra })

const cask = (name: string, app: string, desc: string, version: string, extra: Partial<BrewPackage> = {}) =>
  pkg(true, {
    name,
    desc,
    version,
    installedVersion: version,
    appPaths: [`/Applications/${app}.app`],
    artifacts: [`${app}.app`],
    ...extra,
  })

// What is behind in this Mac: new = the version Homebrew offers now.
const behind = (newVersion: string): Partial<BrewPackage> => ({ outdated: true, version: newVersion })

export const packages: BrewPackage[] = [
  formula('git', 'Distributed revision control system', '2.52.0'),
  formula('node', 'Platform built on V8 to build network applications', '24.1.0', behind('24.2.0')),
  formula('python@3.13', 'Interpreted, interactive, object-oriented programming language', '3.13.4', behind('3.13.5')),
  formula('openssl@3', 'Cryptography and SSL/TLS toolkit', '3.5.0', {
    ...behind('3.5.2'),
    installedOnRequest: false,
    installedAsDependency: true,
    dependencies: [],
  }),
  formula('curl', 'Get a file from an HTTP, HTTPS or FTP server', '8.14.0', { dependencies: ['openssl@3', 'zlib'] }),
  formula('ffmpeg', 'Play, record, convert, and stream audio and video', '7.1.1', behind('7.1.2')),
  formula('wget', 'Internet file retriever', '1.25.0'),
  formula('jq', 'Lightweight and flexible command-line JSON processor', '1.8.1'),
  formula('ripgrep', 'Search tool like grep and The Silver Searcher', '14.1.1'),
  formula('fd', 'Simple, fast and user-friendly alternative to find', '10.3.0'),
  formula('bat', 'Clone of cat(1) with syntax highlighting and Git integration', '0.25.0'),
  formula('fzf', 'Command-line fuzzy finder written in Go', '0.62.0'),
  formula('htop', 'Improved top (interactive process viewer)', '3.4.1'),
  formula('tmux', 'Terminal multiplexer', '3.5a'),
  formula('neovim', 'Ambitious Vim-fork focused on extensibility and agility', '0.11.2'),
  formula('go', 'Open source programming language to build simple/reliable/efficient software', '1.25.1'),
  formula('rust', 'Safe, concurrent, practical language', '1.88.0'),
  formula('gh', 'GitHub command-line tool', '2.74.0'),
  formula('tree', 'Display directories as trees (with optional color/HTML output)', '2.2.1'),
  formula('mise', 'Polyglot runtime manager (asdf rust clone)', '2025.6.1', { tap: 'homebrew/core' }),
  formula('postgresql@17', 'Object-relational database system', '17.5'),
  formula('redis', 'Persistent key-value database, with built-in net interface', '8.0.2'),
  formula('nginx', 'HTTP(S) server and reverse proxy, and IMAP/POP3 proxy server', '1.27.5'),
  formula('imagemagick@6', 'Tools and libraries to manipulate images in many formats', '6.9.13-25', {
    deprecated: true,
    deprecation: {
      disabled: false,
      reason: 'unmaintained',
      deprecatedOn: '2026-11-18',
      disableOn: '2027-11-18',
      replacement: 'imagemagick',
      replacementIsCask: false,
    },
  }),
  formula('openjdk@21', 'Development kit for the Java programming language', '21.0.7', { kegOnly: true }),
  formula('zlib', 'General-purpose lossless data-compression library', '1.3.1', {
    installedOnRequest: false,
    installedAsDependency: true,
    dependencies: [],
  }),
  formula('readline', 'Library for command-line editing', '8.3', {
    installedOnRequest: false,
    installedAsDependency: true,
    dependencies: [],
  }),
  formula('terraform', 'Tool to build, change, and version infrastructure', '1.12.2', {
    tap: 'hashicorp/tap',
    pinned: true,
  }),
  cask('firefox', 'Firefox', 'Web browser', '140.0', { ...behind('141.0'), autoUpdates: true }),
  cask('visual-studio-code', 'Visual Studio Code', 'Open-source code editor', '1.101.0', {
    ...behind('1.102.0'),
    autoUpdates: true,
  }),
  cask('iterm2', 'iTerm', 'Terminal emulator as alternative to Apple\u2019s Terminal app', '3.5.14'),
  cask('rectangle', 'Rectangle', 'Move and resize windows using keyboard shortcuts or snap areas', '0.88'),
  cask('raycast', 'Raycast', 'Control your tools with a few keystrokes', '1.100.0', { autoUpdates: true }),
  cask('slack', 'Slack', 'Team communication and collaboration software', '4.44.65', { autoUpdates: true }),
  cask('spotify', 'Spotify', 'Music streaming service', '1.2.66', { autoUpdates: true }),
  cask('docker', 'Docker', 'App to build and share containerized applications', '4.42.0', { autoUpdates: true }),
  cask('obsidian', 'Obsidian', 'Knowledge base that works on top of a local folder of plain text files', '1.8.10'),
  cask('vlc', 'VLC', 'Multimedia player', '3.0.21'),
  cask('1password', '1Password', 'Password manager', '8.10.78', { autoUpdates: true }),
  cask('figma', 'Figma', 'Collaborative team software', '125.4.7', { autoUpdates: true }),
]

export const outdated: OutdatedPackage[] = packages
  .filter((p) => p.outdated)
  .map((p) => ({
    name: p.name,
    isCask: p.isCask,
    installedVersions: [p.installedVersion],
    currentVersion: p.version,
    pinned: p.pinned,
    heldDays: 0,
    securityFix: p.name === 'openssl@3',
  })) as OutdatedPackage[]

export const vulnerabilities: VulnResult[] = packages
  .filter((p) => !p.isCask)
  .map((p) => {
    const base = { name: p.name, isCask: false, version: p.installedVersion, skipped: false, patched: [], open: [] }
    if (p.name === 'openssl@3') {
      return {
        ...base,
        open: [
          {
            id: 'CVE-2026-31337',
            severity: 'high',
            summary: 'Out-of-bounds read when parsing a malformed certificate chain.',
            aliases: ['GHSA-demo-0001'],
            fixedVersions: ['3.5.2'],
          },
        ],
      }
    }
    if (p.name === 'curl') {
      return {
        ...base,
        open: [
          {
            id: 'CVE-2026-27182',
            severity: 'medium',
            summary: 'Credentials can leak to another host when a redirect changes the scheme.',
            aliases: [],
            fixedVersions: ['8.15.0'],
          },
        ],
      }
    }
    return base
  }) as VulnResult[]

export const services: Service[] = [
  {
    name: 'postgresql@17',
    status: 'started',
    user: 'sam',
    running: true,
    pid: 4242,
    registered: true,
    file: '/opt/homebrew/opt/postgresql@17/homebrew.mxcl.postgresql@17.plist',
  },
  {
    name: 'redis',
    status: 'started',
    user: 'sam',
    running: true,
    pid: 4310,
    registered: true,
    file: '/opt/homebrew/opt/redis/homebrew.mxcl.redis.plist',
  },
  { name: 'nginx', status: 'none', user: '', running: false, pid: 0, registered: false },
] as Service[]

export const taps = [
  { name: 'homebrew/core', trust: 'official', formulaCount: 8200, caskCount: 0 },
  { name: 'homebrew/cask', trust: 'official', formulaCount: 0, caskCount: 7600 },
  { name: 'hashicorp/tap', trust: 'trusted', formulaCount: 34, caskCount: 2 },
].map((tap) => ({ ...tap, remote: `https://github.com/${tap.name}`, lastCommit: '2 days ago' }))

/** What the demo says Homebrew trusts: one tap, and one formula from a tap that is otherwise blocked. */
export const trustList = {
  supported: true,
  entries: [
    {
      kind: 'tap',
      name: 'hashicorp/tap',
      tap: 'hashicorp/tap',
      item: '',
      byRemote: false,
      trustedAt: '2026-12-10T09:30:00Z',
    },
    { kind: 'formula', name: 'acme/tools/deploy-helper', tap: 'acme/tools', item: 'deploy-helper', byRemote: false },
  ],
}

export const collections = [
  {
    name: 'Web development',
    description: 'Runtimes, editors and tools for building websites',
    packages: [
      { name: 'node', isCask: false },
      { name: 'visual-studio-code', isCask: true },
      { name: 'nginx', isCask: false },
    ],
  },
  {
    name: 'Terminal essentials',
    description: 'Faster ways to search, view and move around in the shell',
    packages: [
      { name: 'ripgrep', isCask: false },
      { name: 'fd', isCask: false },
      { name: 'bat', isCask: false },
      { name: 'fzf', isCask: false },
    ],
  },
]

// Snapshots of what is installed, as the Maintenance view lists them. Invented, like the rest.
export const snapshots = [
  {
    id: '20261227-091500',
    taken: '2026-12-27T09:15:00Z',
    reason: 'upgradeAll',
    counts: { formulae: 9, casks: 6, taps: 1, mas: 0, vscode: 0, other: 0 },
    change: { first: false, added: 1, removed: 0, updated: 4 },
    bytes: 3100,
  },
  {
    id: '20261223-180000',
    taken: '2026-12-23T18:00:00Z',
    reason: 'manual',
    counts: { formulae: 8, casks: 6, taps: 1, mas: 0, vscode: 0, other: 0 },
    change: { first: false, added: 0, removed: 1, updated: 0 },
    bytes: 3000,
  },
  {
    id: '20261218-100000',
    taken: '2026-12-18T10:00:00Z',
    reason: 'auto',
    counts: { formulae: 9, casks: 6, taps: 1, mas: 0, vscode: 0, other: 0 },
    change: { first: true, added: 0, removed: 0, updated: 0 },
    bytes: 3000,
  },
]

// An Intel Homebrew left in /usr/local on the demo's Apple Silicon Mac, as the Maintenance view shows it. Invented.
const intelUninstall =
  '/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/uninstall.sh)" -- --path=/usr/local'
export const armMove = {
  applicable: true,
  detected: true,
  prefix: '/usr/local',
  formulae: [
    { name: 'wget', version: '1.25.0', tap: 'homebrew/core', onRequest: true, built: false },
    { name: 'jq', version: '1.7.1', tap: 'homebrew/core', onRequest: true, built: false },
    { name: 'ffmpeg', version: '7.1', tap: 'homebrew/core', onRequest: true, built: false },
    { name: 'libidn2', version: '2.3.7', tap: 'homebrew/core', onRequest: false, built: false },
  ],
  casks: [{ name: 'iterm2', version: '3.5.0' }],
  taps: [],
  dependencies: 1,
  brewfile: 'brew "ffmpeg"\nbrew "jq"\nbrew "wget"\ncask "iterm2"\n',
  brew: '/opt/homebrew/bin/brew',
  brewPrefix: '/opt/homebrew',
  pathBrew: '/usr/local/bin/brew',
  nativePrefix: '/opt/homebrew',
  ready: true,
  usingIntel: false,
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
      { name: 'ffmpeg', cask: false, tap: '' },
      { name: 'iterm2', cask: true, tap: '' },
    ],
    present: [
      { name: 'wget', cask: false, tap: '' },
      { name: 'jq', cask: false, tap: '' },
    ],
    skipped: [],
    tapsToAdd: [],
    tapsPresent: [],
    other: [],
    differentCpu: true,
    pins: [],
    services: [],
    hasData: false,
    merge: { favorites: 0, tags: 0, notes: 0, notesKept: 0, held: 0, settings: [] },
  },
  bottles: [{ name: 'ffmpeg', state: 'bottle' }],
  buildFromSource: 0,
  commands: [
    { kind: 'uninstallPreview', text: intelUninstall + ' --dry-run' },
    { kind: 'uninstall', text: intelUninstall },
  ],
  shellRemove: [{ file: '/Users/sam/.zprofile', number: 2, text: 'eval "$(/usr/local/bin/brew shellenv)"' }],
  shellAdd: { line: 'eval "$(/opt/homebrew/bin/brew shellenv)"', file: '~/.zprofile', present: false },
}

// nodenv and pyenv on the demo Mac, with a Node that has no link yet.
export const versionManagers = [
  {
    id: 'nodenv',
    command: 'nodenv-sync',
    language: 'Node',
    installed: true,
    available: true,
    root: '/Users/sam/.nodenv',
    versions: '/Users/sam/.nodenv/versions',
    kegs: [
      { formula: 'node@22', version: '22.11.0', link: '22.11.0', state: 'synced' },
      { formula: 'node', version: '24.2.0', link: '24.2.0', state: 'notSynced' },
    ],
    links: [{ name: '22.11.0', target: '/opt/homebrew/Cellar/node@22/22.11.0', broken: false }],
    broken: 0,
    needsSync: true,
  },
  {
    id: 'pyenv',
    command: 'pyenv-sync',
    language: 'Python',
    installed: true,
    available: true,
    root: '/Users/sam/.pyenv',
    versions: '/Users/sam/.pyenv/versions',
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
    root: '/Users/sam/.rbenv',
    versions: '/Users/sam/.rbenv/versions',
    kegs: [],
    links: [],
    broken: 0,
    needsSync: false,
  },
]

// Apps of installed casks that are open right now, so Updates shows its marker and a cask upgrade asks first.
export const openApps = [
  { cask: 'firefox', name: 'Firefox', path: '/Applications/Firefox.app', bundleId: 'org.mozilla.firefox' },
  {
    cask: 'visual-studio-code',
    name: 'Visual Studio Code',
    path: '/Applications/Visual Studio Code.app',
    bundleId: 'com.microsoft.VSCode',
  },
]

const dupItem = (over: Record<string, unknown>) => ({
  kind: 'formula',
  name: '',
  fullName: '',
  tap: 'homebrew/core',
  version: '',
  path: '',
  sizeBytes: 0,
  size: '',
  linked: false,
  neededBy: [] as string[],
  appStore: false,
  removable: true,
  ...over,
})

// Things installed twice, as the Duplicates tab lists them.
export const duplicates = [
  {
    id: 'manual-copy:firefox:Firefox.app',
    kind: 'manual-copy',
    name: 'Firefox',
    commands: [] as string[],
    judged: true,
    sizeBytes: 640_000_000,
    items: [
      dupItem({
        kind: 'cask',
        name: 'firefox',
        fullName: 'Firefox',
        tap: 'homebrew/cask',
        version: '140.0',
        path: '/Applications/Firefox.app',
        sizeBytes: 320_000_000,
      }),
      dupItem({
        kind: 'app',
        name: 'Firefox.app',
        fullName: 'Firefox.app',
        tap: '',
        version: '',
        path: '/Users/demo/Applications/Firefox.app',
        sizeBytes: 320_000_000,
      }),
    ],
  },
  {
    id: 'formula-and-cask:docker',
    kind: 'formula-and-cask',
    name: 'docker',
    commands: ['docker'],
    judged: true,
    sizeBytes: 1_760_000_000,
    items: [
      dupItem({ name: 'docker', fullName: 'docker', version: '28.2.2', linked: true, sizeBytes: 60_000_000 }),
      dupItem({
        kind: 'cask',
        name: 'docker',
        fullName: 'Docker',
        tap: 'homebrew/cask',
        version: '4.42.0',
        sizeBytes: 1_700_000_000,
      }),
    ],
  },
  {
    id: 'versioned-linked:node',
    kind: 'versioned-linked',
    name: 'node',
    commands: [] as string[],
    judged: false,
    sizeBytes: 150_000_000,
    items: [
      dupItem({
        name: 'node',
        fullName: 'node',
        version: '24.1.0',
        linked: true,
        sizeBytes: 80_000_000,
        neededBy: ['gh'],
        removable: false,
      }),
      dupItem({
        name: 'node@22',
        fullName: 'node@22',
        version: '22.16.0',
        linked: true,
        sizeBytes: 70_000_000,
        neededBy: ['neovim'],
        removable: false,
      }),
    ],
  },
]
