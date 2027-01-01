// The demo's whole backend: every method the app can call on Go, answered from made-up data.
//   reads    answer with the data in data.ts.
//   silent   do nothing and say nothing (window chrome, opening folders, the menu bar).
//   changing would change the Mac in the real app. Here they change nothing, finish as a job that
//            worked, and show a toast: "This is a demo".
// demo.test.ts checks that every method the app can call is in exactly one of the three.
import { emitEvent } from './runtime'
import * as fakeChat from './fakeChat'
import * as fakeTry from './fakeTry'
import { fakeInstallCommandLine, fakeInstallOptionChoices } from './installOptions'
import {
  armMove,
  collections,
  duplicates,
  openApps,
  outdated,
  packages,
  services,
  snapshots,
  taps,
  trustList,
  versionManagers,
  vulnerabilities,
} from './data'

type Fake = (...args: never[]) => unknown
type Args = unknown[]

const NS = 'mead/internal/app.App.'

// Wails calls a method by the FNV-1a hash of its full name.
export function methodID(name: string): number {
  let hash = 0x811c9dc5
  for (const byte of new TextEncoder().encode(NS + name)) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0
  return hash
}

const DAY = 86_400_000
const ago = (ms: number) => new Date(Date.now() - ms).toISOString()

const installedFormulae = packages.filter((p) => !p.isCask)
const installedCasks = packages.filter((p) => p.isCask)

const catalog = [
  {
    name: 'imagemagick',
    isCask: false,
    desc: 'Tools and libraries to manipulate images in many formats',
    version: '7.1.2',
  },
  {
    name: 'btop',
    isCask: false,
    desc: 'Resource monitor. C++ version and continuation of bashtop and bpytop',
    version: '1.4.3',
  },
  { name: 'lazygit', isCask: false, desc: 'Simple terminal UI for git commands', version: '0.52.0' },
  { name: 'zoxide', isCask: false, desc: 'Shell extension to navigate your filesystem faster', version: '0.9.8' },
  { name: 'arc', isCask: true, desc: 'Browser with a sidebar', version: '1.100.0' },
  { name: 'zed', isCask: true, desc: 'Multiplayer code editor', version: '0.190.5' },
].map((p) => ({ ...p, homepage: `https://example.com/${p.name}`, tap: 'homebrew/core' }))

const flags = { deprecated: false, disabled: false, autoUpdates: false }
const asResult = (p: {
  name: string
  isCask: boolean
  desc: string
  version: string
  homepage: string
  tap: string
}) => ({
  ...flags,
  ...p,
})

const allResults = [...packages.map(asResult), ...catalog.map(asResult)]

const chatSettings = { enabled: true, agent: '' }
// House rules live in the page only, so a visitor can try the list. The real checks are on the Go side.
const houseRules = { rules: [] as string[], on: true, maxRules: 20, maxLength: 200 }
function setHouseRules(rules: unknown, on: unknown) {
  if (Array.isArray(rules))
    houseRules.rules = rules
      .map((r) => String(r).trim())
      .filter(Boolean)
      .slice(0, 20)
  houseRules.on = on !== false
  return { ...houseRules, rules: [...houseRules.rules] }
}
const doctorWarnings = [
  {
    text: 'Some kegs in your Cellar are not linked.\nFormulae that depend on them will fail to build or run.\n\nRun `brew link` on these:\n  tree',
    check: 'check_for_unlinked_but_not_keg_only',
    fix: { kind: 'link', names: ['tree'] },
  },
]

const demoDiagnostics = [
  'Made by mead on this Mac. Nothing was sent anywhere.',
  '',
  '### System',
  'mead: 3.5.0',
  'macOS: 15.2 (arm64)',
  'Chip: Apple M2',
  'Rosetta 2: no',
  '',
  '### Homebrew',
  'Homebrew 7.0.21',
  '',
  '### brew config',
  'HOMEBREW_VERSION: 7.0.21',
  'HOMEBREW_PREFIX: /opt/homebrew',
  'HOMEBREW_CACHE: ~/Library/Caches/Homebrew',
  'macOS: 15.2-arm64',
  '',
  '### brew doctor',
  'Not run in this session. Run it from Maintenance > Doctor in mead, or run `brew doctor` in Terminal, then copy this again.',
].join('\n')

const reads: Record<string, Fake> = {
  AnalyticsEnabled: () => false,
  AssistantActivity: () => [],
  AssistantAgents: () => [fakeChat.demoAgent],
  AssistantChat: () => fakeChat.chat(),
  AssistantAsk: (text: string) => fakeChat.ask(text),
  AssistantSend: (text: string) => fakeChat.ask(text),
  AssistantStart: () => fakeChat.start(),
  AssistantCancel: () => fakeChat.cancel(),
  AssistantStop: () => fakeChat.stop(),
  AssistantInstallOptions: () => [],
  AssistantSetup: () => ({
    path: '/Applications/mead.app/Contents/MacOS/mead',
    command: '/Applications/mead.app/Contents/MacOS/mead --mcp',
    permissions: { enabled: true, tools: {}, shareNotes: false, otherTaps: false },
    readTools: ['list_installed', 'list_updates', 'check_vulnerabilities', 'ui_map', 'ui_point'],
    changeTools: ['install', 'upgrade', 'uninstall'],
    homebrewServer: [],
  }),
  BrewSettings: () => ({ path: '~/.homebrew/brew.env', settings: [] }),
  BrewfileDiff: () => ({
    path: '/Users/sam/.Brewfile',
    exists: true,
    notInstalled: [],
    notInFile: [],
    inSync: 38,
    other: 0,
  }),
  BrewfileEntries: () => [],
  BrewfileInfo: () => ({ path: '/Users/sam/.Brewfile', custom: false, exists: true, vulnsSupported: true }),
  BrokenPackages: () => [],
  // Nothing is broken in the demo, and a web page can't look at the visitor's disk anyway.
  CheckCasks: () => ({ checked: installedCasks.length, issues: [] }),
  SetCaskSkipped: () => undefined,
  BundleCleanupPreview: () => [],
  Capabilities: () => ({
    hasGatekeeper: true,
    hasAppStore: false,
    hasTimeMachine: true,
    hasTouchID: false,
    hasAppAdoption: true,
    hasAppBundles: true,
    hasFinder: true,
    hasFloatingTitleBar: true,
    hasCmdModifierKey: true,
  }),
  CaskIcon: () => '',
  ChatSettings: () => chatSettings,
  CheckAssistant: () => ({ ok: true, name: 'Demo', error: '' }),
  CheckTapURL: () => 'password',
  CoolOffDays: () => 0,
  CoreTapped: () => false,
  CustomAssistants: () => [],
  HouseRules: () => ({ ...houseRules, rules: [...houseRules.rules] }),
  SetHouseRules: setHouseRules,
  DamagedStore: () => '',
  Deps: () => 'openssl@3\nzlib',
  DepsGraph: (name: string) => ({
    root: name,
    nodes: [
      { name, isCask: false },
      { name: 'openssl@3', isCask: false },
      { name: 'zlib', isCask: false },
    ],
    edges: [
      { from: name, to: 'openssl@3' },
      { from: name, to: 'zlib' },
    ],
  }),
  Discover: (kind: string) => ({
    stale: false,
    fetchedAt: ago(3_600_000),
    items: catalog.map((p, i) => ({
      ...asResult(p),
      installs: 90_000 - i * 11_000,
      growth: kind === 'trending' ? 40 + i : 0,
    })),
  }),
  DiscoverEnabled: () => true,
  Doctor: () => 'job-demo',
  DoctorWarnings: () => doctorWarnings,
  FindAppFiles: () => [],
  FindDuplicates: () => duplicates,
  GetCacheInfo: () => ({ path: '~/Library/Caches/Homebrew', sizeBytes: 1_240_000_000, sizeHuman: '1.2 GB' }),
  GetCollections: () => collections,
  GetInfo: (name: string, isCask: boolean) =>
    packages.find((p) => p.name === name && p.isCask === isCask) ??
    packages.find((p) => p.name === name) ?? { ...packages[0], name, fullName: name, isCask },
  GetSystemInfo: () => ({
    brewPath: '/opt/homebrew/bin/brew',
    brewVersion: 'Homebrew 7.0.21',
    prefix: '/opt/homebrew',
    cellar: '/opt/homebrew/Cellar',
    caskroom: '/opt/homebrew/Caskroom',
    installedFormulaCount: installedFormulae.length,
    installedCaskCount: installedCasks.length,
    outdatedCount: outdated.length,
    deprecatedCount: packages.filter((p) => p.deprecated).length,
    disabledCount: 0,
    pinnedCount: packages.filter((p) => p.pinned).length,
    homebrewLastUpdated: ago(2 * 3_600_000),
  }),
  GetUserData: () => ({
    favorites: { 'formula:git': true, 'cask:raycast': true },
    tags: { 'formula:postgresql@17': ['work'], 'formula:redis': ['work'] },
    notes: {},
    snoozed: {},
    settings: { caskAppDir: '' },
    history: [
      { time: ago(DAY), action: 'upgrade', name: 'ripgrep', isCask: false, success: true },
      { time: ago(2 * DAY), action: 'install', name: 'lazygit', isCask: false, success: true },
      { time: ago(5 * DAY), action: 'upgrade', name: 'slack', isCask: true, success: true },
    ],
  }),
  IncludeCasks: () => ({ autoUpdates: true, latest: false }),
  InspectCaskBeforeInstall: () => null,
  InspectCaskSecurity: () => null,
  IntelNotice: () => false,
  LargestInstalledPackages: () => [
    { name: 'openjdk@21', isCask: false, sizeBytes: 320_000_000, sizeHuman: '320 MB' },
    { name: 'rust', isCask: false, sizeBytes: 290_000_000, sizeHuman: '290 MB' },
    { name: 'ffmpeg', isCask: false, sizeBytes: 78_000_000, sizeHuman: '78 MB' },
  ],
  Leaves: () => installedFormulae.filter((p) => p.installedOnRequest).map((p) => p.name),
  LinkPreview: () => [],
  ListInstalled: () => packages,
  LocalDataPath: () => '~/Library/Application Support/mead/store.json',
  // Trying a tool runs a program on the visitor's Mac, which a web page can't do. These show the command the
  // real app would run and made-up output, and end the way a try does.
  FormulaCommands: (name: string) =>
    fakeTry.formulaCommands(
      name,
      installedFormulae.some((p) => p.name === name)
    ),
  // A web page can't open Terminal. The real app types the command there without running it.
  OpenCommandInTerminal: () => undefined,
  TryCancel: (id: string) => fakeTry.cancel(id),
  TryCommands: (name: string) =>
    fakeTry.commands(
      name,
      installedFormulae.some((p) => p.name === name)
    ),
  TryPlan: (name: string, command: string, argLine: string, allowNetwork: boolean) =>
    fakeTry.plan(name, command, argLine, allowNetwork),
  TryRun: (id: string, name: string, command: string, argLine: string, allowNetwork: boolean) => {
    const known = installedFormulae.find((p) => p.name === name) ?? allResults.find((p) => p.name === name)
    fakeTry.run(id, name, command, argLine, allowNetwork, {
      installed: installedFormulae.some((p) => p.name === name),
      version: known?.version ?? '1.0.0',
    })
  },
  // Seen, so the first-run checklist never opens in the demo.
  SetupChecklistSeen: () => true,
  MarkSetupChecklistSeen: () => undefined,
  SetupCheck: () => ({
    brew: '/opt/homebrew/bin/brew',
    prefix: '/opt/homebrew',
    user: 'demo',
    shell: '/bin/zsh',
    attention: 0,
    checks: ['brew', 'admin', 'ownership', 'prefix', 'brews', 'shell', 'shadow', 'casks'].map((id) => ({
      id,
      status: 'ok',
      reason: '',
      items: [],
      shadows: [],
      commands: [],
    })),
  }),
  MacOutlook: () => ({
    arch: 'arm64',
    macos: '26.2',
    macosName: 'Tahoe',
    bottleTag: 'arm64_tahoe',
    status: 'ok',
    relevant: false,
    events: [],
    checked: 0,
    builtFromSource: [],
    noBottle: [],
    atRisk: [],
  }),
  MasAppIcon: () => '',
  MasAvailable: () => false,
  MasList: () => [],
  MasOutdated: () => [],
  MasSearch: () => [],
  MenuBarStatus: () => ({ available: false, enabled: false }),
  Missing: () => [],
  MoveBundleSummary: () => null,
  MoveExportSummary: () => ({
    favorites: 2,
    tagged: 2,
    notes: 0,
    held: 0,
    pins: 1,
    services: 2,
    formulae: installedFormulae.length,
    casks: installedCasks.length,
    taps: taps.length,
  }),
  Outdated: () => outdated,
  RunningApps: (casks: string[]) => openApps.filter((a) => casks.includes(a.cask)),
  RunningAppsForUpgradeAll: () => openApps.filter((a) => outdated.some((o) => o.isCask && o.name === a.cask)),
  PickAssistantProgram: () => '',
  PickProjectFolder: () => '',
  PickBrewfile: () => '',
  PickMoveBundle: () => '',
  PickUserDataFile: () => '',
  PreviewMoveBundle: () => null,
  PreviewUpgradeAll: () => ({
    packages: outdated.map((p) => ({
      name: p.name,
      from: p.installedVersions[0] ?? '',
      to: p.currentVersion,
      size: p.isCask ? '' : '12.4MB',
      snoozed: false,
    })),
    needed: [],
    download: '96.3MB',
    raw: '',
  }),
  Providers: () => [],
  ReleaseNotes: (name: string) => ({
    repo: `example/${name}`,
    url: `https://example.com/${name}/releases`,
    releases: [
      {
        tag: 'latest',
        name: `${name}, newest release`,
        body: 'Fixes\n- A crash when reading large files\n- A security problem in how certificates are checked',
        url: `https://example.com/${name}/releases/latest`,
        published: ago(3 * DAY),
      },
    ],
  }),
  RescanVulnerabilities: () => [],
  ResetTargets: () => [],
  ScanAdoptableApps: () => [],
  ScanLeftovers: () => [],
  ScanVulnerabilities: () => vulnerabilities,
  Search: (query: string) => {
    const q = query.toLowerCase()
    return allResults.filter((p) => p.name.toLowerCase().includes(q) || p.desc.toLowerCase().includes(q))
  },
  SearchPopularity: () => ({}),
  ServiceEnv: () => ({ path: '~/.homebrew/services/env', text: '', exists: false }),
  ServiceLog: () => ({ text: '', truncated: false }),
  ArmMove: () => armMove,
  ArmMoveSize: () => ({ bytes: 1_800_000_000, human: '1.8 GB' }),
  PreviewArmMove: () => ({
    items: [],
    download: { bytes: 96_000_000, human: '96 MB', known: 2, unknown: 0 },
    onDisk: { bytes: 310_000_000, human: '310 MB', known: 2, unknown: 0 },
  }),
  VersionManagers: () => versionManagers,
  Snapshots: () => snapshots,
  SnapshotSettings: () => ({
    dir: '/Users/sam/Library/Application Support/mead/snapshots',
    auto: true,
    keep: 30,
    default: 30,
    max: 365,
    count: snapshots.length,
    bytes: snapshots.reduce((n, s) => n + s.bytes, 0),
  }),
  SnapshotDiff: () => ({
    info: snapshots[2],
    added: [{ kind: 'cask', name: 'iterm2' }],
    removed: [{ kind: 'brew', name: 'wget' }],
    updated: [{ name: 'git', cask: false, from: '2.51.0', to: '2.52.0' }],
    same: 14,
  }),
  PreviewSnapshotRestore: () => ({
    info: snapshots[2],
    plan: {
      manifest: {
        format: 1,
        app: 'mead',
        appVersion: '3.0.0',
        createdAt: snapshots[2].taken,
        arch: 'arm64',
        hasData: false,
      },
      install: [{ name: 'wget', cask: false, tap: '' }],
      present: [{ name: 'git', cask: false, tap: '' }],
      skipped: [],
      tapsToAdd: [],
      tapsPresent: [],
      other: [],
      differentCpu: false,
      pins: [],
      services: [],
      hasData: false,
      merge: { favorites: 0, tags: 0, notes: 0, notesKept: 0, held: 0, settings: [] },
    },
    extra: [{ kind: 'cask', name: 'iterm2' }],
    updated: [],
  }),
  Services: () => services,
  SystemLocale: () => 'en-US',
  Taps: () => taps,
  ListTrust: () => trustList,
  TouchIDSudoStatus: () => ({ available: false, enabled: false }),
  UpdateAvailable: () => '',
  Uses: () => [],
  VerifyPackages: () => [],
  VulnWatch: () => ({ on: false, hours: 24, choices: [6, 12, 24, 168] }),
  CleanupSuggestions: () => ({
    suggestions: [],
    totalBytes: 0,
    totalHuman: '0 B',
    excluded: [],
    checked: installedFormulae.length,
    noEvidence: 0,
    spotlight: false,
    generatedAt: Math.floor(Date.now() / 1000),
  }),
  PreviewInstall: () => ({
    items: [],
    download: { bytes: 0, human: '0 B', known: 0, unknown: 0 },
    onDisk: { bytes: 0, human: '0 B', known: 0, unknown: 0 },
    lookupsOff: true,
  }),
  PreviewInstallVulns: () => ({}),
  InstallOptionChoices: (...a: unknown[]) => fakeInstallOptionChoices(String(a[0]), a[1] === true),
  InstallCommandLine: (...a: unknown[]) =>
    fakeInstallCommandLine(
      a[0] as 'install',
      String(a[1]),
      a[2] === true,
      Array.isArray(a[3]) ? (a[3] as string[]) : []
    ),
  SavedInstallOptions: () => [],
  // The demo has no folders to read, so a project is a made-up web app.
  ScanProject: () => ({
    name: 'web-app',
    path: '/Users/demo/Code/web-app',
    files: [
      { path: '.nvmrc', bytes: 7 },
      { path: 'package.json', bytes: 412 },
    ],
    skipped: [{ path: '.env', reason: 'secret' }],
    items: [
      {
        tool: 'node',
        formula: 'node@22',
        versioned: true,
        wanted: '22.11.0',
        sources: [{ file: '.nvmrc', detail: '', version: '22.11.0' }],
        conflict: false,
        status: 'install',
        selected: true,
        explain: '',
      },
    ],
    casks: [],
    foreign: [],
    hasBrewfile: false,
    hasDocker: false,
    truncated: false,
    managers: [],
    brewfile: '',
  }),
  PreviewProject: () => ({
    items: [],
    download: { bytes: 0, human: '0 B', known: 0, unknown: 0 },
    onDisk: { bytes: 0, human: '0 B', known: 0, unknown: 0 },
    lookupsOff: true,
  }),
  PreviewLookupsEnabled: () => false,
  Config: () => 'HOMEBREW_VERSION: 7.0.21',
  // The demo keeps no token. Testing one answers with made-up numbers and asks GitHub nothing.
  GitHubTokenStatus: () => ({ saved: false, last4: '' }),
  TestGitHubToken: (token: string) => ({
    limit: token ? 5000 : 60,
    remaining: token ? 4998 : 57,
    resets: new Date(Date.now() + 40 * 60_000).toISOString(),
    authenticated: !!token,
  }),
  Diagnostics: () => ({
    text: demoDiagnostics,
    issueUrl: 'https://github.com/Homebrew/brew/issues/new/choose',
  }),
  CopyText: () => true,
  CancelJob: () => false,
  // The demo's pretend jobs never fail, so there is nothing to explain.
  ExplainJob: () => null,
  RunJobNext: () => false,
  SendJobInput: () => false,
}

// Answered with nothing: they only move windows, open folders or tell the menu bar something.
const silent = [
  'CancelInstallPreview',
  'CancelUpgradePreview',
  'DismissIntelNotice',
  'ExportDependencyGraphPNG',
  'NotifyJobDone',
  'OpenCaskApp',
  'OpenPackageWindow',
  'RestartApp',
  'RevealLocalDataFile',
  'RevealPackage',
  'RevealServiceFile',
  'RevealServiceLog',
  'RevealSnapshots',
  'SetUpdates',
  'ForgetInstallOptions',
  'ClearVulnAlerts',
  'SetMenuBar',
  'SetMenuBarLabels',
  'SetToolbar',
  'ShowContextMenu',
  'UIReport',
]

// Would change something in the real app.
const changing = [
  'SaveGitHubToken',
  'RemoveGitHubToken',
  'QuitApps',
  'TrashDuplicateApp',
  'AddToBrewfile',
  'StartArmMove',
  'SyncVersionManager',
  'AdoptCask',
  'AnalyticsSetEnabled',
  'ApplyDoctorFix',
  'Autoremove',
  'BrewfileVulns',
  'BundleCheck',
  'BundleCleanup',
  'BundleInstall',
  'BundleList',
  'Cleanup',
  'ClearAllData',
  'ClearAssistantActivity',
  'ClearCache',
  'ClearHistory',

  'CreateSnapshot',
  'DeleteLeftovers',
  'ExportBrewfileToFile',
  'ExportMoveBundle',
  'ExportUserDataToFile',
  'FinishMoveBundle',
  'GistLogs',
  'ImportBrewfile',
  'ImportMoveBundle',
  'ImportUserDataFromFile',
  'Install',
  'InstallAssistant',
  'InstallCollection',
  'InstallProject',
  'InstallVersion',
  'InstallWith',
  'Link',
  'MasInstall',
  'MasUninstall',
  'MasUpgrade',
  'MasUpgradeAll',
  'MergeMoveData',
  'MigrateRenamed',
  'Pin',
  'Reinstall',
  'ReinstallWith',
  'RemoveAssistant',
  'RemoveCaskEntry',
  'RemoveEntryFromBrewfile',
  'RemoveFromBrewfile',
  'RemoveQuarantine',
  'RepairTaps',
  'ResetBrewSetting',
  'ResetHomebrew',
  'RunSetup',
  'SaveAssistant',
  'SaveSnapshot',
  'DeleteSnapshot',
  'RestoreSnapshot',
  'ExportSnapshot',
  'SetSnapshotSettings',
  'ServiceKill',
  'ServiceRestart',
  'ServiceRun',
  'ServiceStart',
  'ServiceStop',
  'ServicesCleanup',
  'SetAssistantPermissions',
  'SetBrewSetting',
  'SetBrewfilePath',
  'SetCaskAppDir',
  'SetChatSettings',
  'SetCoolOffDays',
  'SetDiscoverEnabled',
  'SetIncludeCasks',
  'SetKeep',
  'SetMenuBarEnabled',
  'SetNote',
  'SetPreviewLookupsEnabled',
  'SetServiceEnv',
  'SetTags',

  'SetVulnWatch',
  'SnoozePackage',
  'StartTouchIDSudoSetup',
  'TapAdd',
  'TapAddFrom',
  'TapCore',
  'TapRemove',
  'TapRemoveForce',
  'TapTrust',
  'TapUntrust',
  'ToggleFavorite',
  'TrashAppFiles',
  'TrustAdd',
  'TrustRemove',
  'Uninstall',
  'UninstallElevated',
  'Unlink',
  'Unpin',
  'UnsnoozePackage',
  'UntapCore',
  'Update',
  'UpdateQuiet',
  'Upgrade',
  'UpgradeAll',
  'UpgradeFormulae',
]

export const fakeMethods = {
  reads: Object.keys(reads),
  silent,
  changing,
}

/** What the demo says when something would change the Mac. */
export const DEMO_MESSAGE = 'This is a demo'

let notify: ((message: string) => void) | null = null
let lastToast = 0

/** The demo page gives this the toast, so this file needs nothing from the app. */
export function setDemoNotifier(fn: ((message: string) => void) | null) {
  notify = fn
}

let jobs = 0
function pretendJob(): string {
  const id = `demo-job-${++jobs}`
  // Quiet, so no console opens and no toast of its own. It finishes at once and worked.
  emitEvent('job:start', { id, title: DEMO_MESSAGE, quiet: true })
  emitEvent('job:done', { id, success: true, exitCode: 0 })
  return id
}

function refuse(): string {
  const now = Date.now()
  if (now - lastToast > 1500) {
    lastToast = now
    notify?.(DEMO_MESSAGE)
  }
  return pretendJob()
}

const byID = new Map<number, { name: string; fn: (args: Args) => unknown }>()

/** Every method called so far and which kind it was, so a test can see what the page did. */
export const callLog: { name: string; kind: 'read' | 'silent' | 'changing' }[] = []
const kinds = new Map<string, 'read' | 'silent' | 'changing'>()
for (const n of Object.keys(reads)) kinds.set(n, 'read')
for (const n of silent) kinds.set(n, 'silent')
for (const n of changing) kinds.set(n, 'changing')
for (const [name, fn] of Object.entries(reads))
  byID.set(methodID(name), { name, fn: (a) => (fn as (...x: Args) => unknown)(...a) })
for (const name of silent) byID.set(methodID(name), { name, fn: () => undefined })
for (const name of changing) byID.set(methodID(name), { name, fn: () => refuse() })

/** The one place a binding call ends up. */
export async function callFake(id: number, args: Args): Promise<unknown> {
  const method = byID.get(id)
  if (!method) throw new Error(`The demo has no answer for method ${id}`)
  callLog.push({ name: method.name, kind: kinds.get(method.name) ?? 'read' })
  return method.fn(args)
}
