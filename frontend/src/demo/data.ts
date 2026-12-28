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
