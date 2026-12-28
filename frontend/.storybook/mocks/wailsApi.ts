// Default answers for App's Go methods, installed once in preview.tsx (see
// wails.ts). Deterministic, no network: CaskIcon/MasAppIcon resolve empty so
// PackageIcon always falls back to its monogram tile.
import type { BrewPackage } from '../../src/lib/api'
import { fakeInstallCommandLine, fakeInstallOptionChoices } from '../../src/demo/installOptions'
import { fakeInstallPreview } from '../../src/test/installPreviewFixtures'
import { fakeProjectPlan, fakeProjectPreview } from '../../src/test/projectFixtures'
import { setupFine } from '../../src/test/setupFixtures'
import { armNothing } from '../../src/test/armMoveFixtures'
import {
  fakeSnapshotDiff,
  fakeSnapshotRestore,
  fakeSnapshotSettings,
  fakeSnapshots,
} from '../../src/test/snapshotFixtures'

export function fakePackage(name: string, isCask: boolean, overrides: Partial<BrewPackage> = {}): BrewPackage {
  return {
    name,
    fullName: name,
    isCask,
    tap: isCask ? 'homebrew/cask' : 'homebrew/core',
    desc: `A fake ${isCask ? 'cask' : 'formula'} used for Storybook.`,
    homepage: 'https://example.com',
    license: 'MIT',
    version: '1.2.3',
    installedVersion: '1.2.3',
    installed: true,
    outdated: false,
    pinned: false,
    deprecated: false,
    disabled: false,
    kegOnly: false,
    kegOnlyByMacos: false,
    caveats: '',
    dependencies: isCask ? [] : ['openssl@3', 'readline'],
    installedOnRequest: true,
    installedAsDependency: false,
    autoUpdates: false,
    artifacts: isCask ? [`${name}.app`] : [],
    appPaths: [],
    linked: true,
    renamedFrom: '',
    conflictsWith: [],
    otherVersions: name === 'node' ? ['node@24', 'node@22'] : [],
    zapTrashPaths: [],
    ...overrides,
  } as BrewPackage
}

const installed = [
  fakePackage('git', false, { desc: 'Distributed revision control system' }),
  fakePackage('node', false, {
    desc: 'Platform built on V8',
    installedVersion: '24.1.0',
    version: '24.2.0',
    outdated: true,
  }),
  fakePackage('terraform', false, { tap: 'hashicorp/tap', pinned: true }),
  fakePackage('old-tool', false, {
    deprecated: true,
    deprecation: {
      disabled: false,
      reason: 'unmaintained',
      deprecatedOn: '2025-12-08',
      disableOn: '2099-12-08',
      replacement: 'new-tool',
      replacementIsCask: false,
    },
  }),
  fakePackage('firefox', true, { desc: 'Web browser', autoUpdates: true, appPaths: ['/Applications/Firefox.app'] }),
  fakePackage('iterm2', true, { desc: 'Terminal emulator', appPaths: ['/Applications/iTerm.app'] }),
]

export const fakeTaps = [
  { name: 'dakilloth/mead', trust: 'trusted', formulaCount: 0, caskCount: 1 },
  { name: 'hashicorp/tap', trust: 'untrusted', formulaCount: 34, caskCount: 2 },
  { name: 'homebrew/core', trust: 'official', formulaCount: 8000, caskCount: 0 },
].map((tap) => ({ ...tap, remote: `https://github.com/${tap.name}`, lastCommit: '2 days ago' }))

/** What Homebrew trusts in the stories: a tap, a formula, a cask and a command. */
export const fakeTrust = {
  supported: true,
  entries: [
    {
      kind: 'tap',
      name: 'dakilloth/mead',
      tap: 'dakilloth/mead',
      item: '',
      byRemote: false,
      trustedAt: '2026-12-10T09:30:00Z',
    },
    { kind: 'formula', name: 'hashicorp/tap/terraform', tap: 'hashicorp/tap', item: 'terraform', byRemote: false },
    {
      kind: 'cask',
      name: 'acme/tools/deploy-console',
      tap: 'acme/tools',
      item: 'deploy-console',
      byRemote: false,
      trustedAt: '2026-12-20T14:05:00Z',
    },
    { kind: 'command', name: 'acme/tools/deploy', tap: 'acme/tools', item: 'deploy', byRemote: false },
  ],
}

/** For a call that should fail: rejects the way a Wails-bound method does. */
export const fakeDiagnostics = {
  issueUrl: 'https://github.com/Homebrew/brew/issues/new/choose',
  text: [
    'Made by mead on this Mac. Nothing was sent anywhere.',
    '',
    '### System',
    'mead: 3.5.0',
    'macOS: 15.2 (arm64)',
    'Chip: Apple M2',
    '',
    '### brew config',
    'HOMEBREW_VERSION: 5.0.3',
    'HOMEBREW_CACHE: ~/Library/Caches/Homebrew',
    'HOMEBREW_GITHUB_API_TOKEN: set',
    '',
    '### brew doctor',
    'Not run in this session. Run it from Maintenance > Doctor in mead, or run `brew doctor` in Terminal, then copy this again.',
  ].join('\n'),
}

export const fails = (message: string) => () => Promise.reject(new Error(message))

/** What opening a bundle from an Intel Mac shows on an Apple silicon one. */
export const storyMovePlan = {
  manifest: {
    format: 1,
    app: 'mead',
    appVersion: '3.0.0',
    createdAt: '2026-12-20T10:00:00Z',
    arch: 'x86_64',
    hasData: true,
  },
  install: [
    { name: 'jq', cask: false, tap: '' },
    { name: 'hashicorp/tap/terraform', cask: false, tap: 'hashicorp/tap' },
    { name: 'firefox', cask: true, tap: '' },
  ],
  present: [{ name: 'wget', cask: false, tap: '' }],
  skipped: [
    { name: 'parallels-intel', cask: true, tap: '', reason: 'intelOnly' },
    { name: 'gone-tool', cask: false, tap: '', reason: 'unavailable' },
  ],
  tapsToAdd: ['hashicorp/tap'],
  tapsPresent: [],
  other: ['mas Things 3'],
  differentCpu: true,
  pins: [{ name: 'jq', cask: false }],
  services: ['postgresql@17'],
  hasData: true,
  merge: { favorites: 4, tags: 3, notes: 2, notesKept: 1, held: 1, settings: ['coolOffDays', 'discover'] },
}

const jobId = () => 'story-job'

export const defaultGoMocks: Record<string, (...args: unknown[]) => unknown> = {
  'app.App.GetInfo': (...args: unknown[]) => {
    const [name, isCask] = args as [string, boolean]
    return fakePackage(name, isCask)
  },
  'app.App.Uses': () => [],
  'app.App.LinkPreview': () => [],
  'app.App.Link': () => 'story-job',
  'app.App.DepsGraph': (...args: unknown[]) => {
    const [name] = args as [string]
    return {
      root: name,
      nodes: [
        { name, isCask: false },
        { name: 'openssl@3', isCask: false },
        { name: 'readline', isCask: false },
      ],
      edges: [
        { from: name, to: 'openssl@3' },
        { from: name, to: 'readline' },
      ],
    }
  },
  'app.App.ListInstalled': () => installed,
  'app.App.BrewfileInfo': () => ({ path: '/Users/me/.Brewfile', custom: false, exists: true, vulnsSupported: true }),
  'app.App.SetBrewfilePath': () => null,
  'app.App.BrewfileEntries': () => [
    { kind: 'brew', name: 'node' },
    { kind: 'cask', name: 'firefox' },
  ],
  'app.App.BrewfileDiff': () => ({
    path: '/Users/me/.Brewfile',
    exists: true,
    notInstalled: [
      { kind: 'brew', name: 'jq' },
      { kind: 'cask', name: 'visual-studio-code' },
    ],
    notInFile: [{ name: 'node', isCask: false }],
    inSync: 1,
    other: 0,
  }),
  'app.App.AddToBrewfile': () => null,
  'app.App.RemoveFromBrewfile': () => null,
  'app.App.RemoveEntryFromBrewfile': () => null,
  'app.App.BundleInstall': () => 'job-1',
  'app.App.MoveExportSummary': () => ({
    favorites: 4,
    tagged: 7,
    notes: 3,
    held: 1,
    pins: 2,
    services: 1,
    formulae: 38,
    casks: 12,
    taps: 2,
  }),
  'app.App.ExportMoveBundle': () => '/Users/me/Desktop/mead-move.zip',
  'app.App.PickMoveBundle': () => '/Users/me/Downloads/mead-move.zip',
  'app.App.PreviewMoveBundle': () => storyMovePlan,
  'app.App.MergeMoveData': () => null,
  'app.App.ImportMoveBundle': () => 'job-move',
  'app.App.FinishMoveBundle': () => [],
  'app.App.Snapshots': () => fakeSnapshots,
  'app.App.SnapshotSettings': () => fakeSnapshotSettings,
  'app.App.SetSnapshotSettings': () => null,
  'app.App.SaveSnapshot': () => fakeSnapshots[0],
  'app.App.DeleteSnapshot': () => null,
  'app.App.SnapshotDiff': () => fakeSnapshotDiff,
  'app.App.PreviewSnapshotRestore': () => fakeSnapshotRestore,
  'app.App.RestoreSnapshot': () => 'job-restore',
  'app.App.ExportSnapshot': () => '/Users/me/Desktop/Brewfile-20261220-090000',
  'app.App.RevealSnapshots': () => null,
  'app.App.BrewfileVulns': () => 'job-2',
  'app.App.IncludeCasks': () => ({ autoUpdates: false, latest: false }),
  'app.App.SetIncludeCasks': () => null,
  'app.App.Outdated': () => [
    { name: 'node', isCask: false, installedVersions: ['24.1.0'], currentVersion: '24.2.0', pinned: false },
    { name: 'firefox', isCask: true, installedVersions: ['140.0'], currentVersion: '141.0', pinned: false },
  ],
  'app.App.ReleaseNotes': (...args: unknown[]) => {
    const name = String(args[0])
    return {
      repo: `example/${name}`,
      url: `https://github.com/example/${name}/releases`,
      releases: [
        {
          tag: 'v24.2.0',
          name: 'Node 24.2.0',
          body: 'Notable changes\n- Faster startup\n- Fixes a crash when reading large files',
          url: `https://github.com/example/${name}/releases/tag/v24.2.0`,
          published: '2026-12-02T10:00:00Z',
        },
      ],
    }
  },
  'app.App.VulnWatch': () => ({ on: false, hours: 24, choices: [6, 12, 24, 168] }),
  'app.App.SetVulnWatch': () => undefined,
  'app.App.ClearVulnAlerts': () => undefined,
  'app.App.CoolOffDays': () => 0,
  'app.App.SetCoolOffDays': () => undefined,
  'app.App.PreviewUpgradeAll': () => ({
    packages: [
      { name: 'node', from: '24.1.0', to: '24.2.0', size: '19.5MB', snoozed: false },
      { name: 'firefox', from: '140.0', to: '141.0', size: '', snoozed: false },
    ],
    needed: [
      { name: 'icu4c@78', from: '78.1', to: '78.2', size: '30.1MB', snoozed: true },
      { name: 'simdjson', from: '', to: '4.2.0', size: '1.2MB', snoozed: false },
    ],
    download: '50.8MB',
    raw: '',
  }),
  'app.App.GetSystemInfo': () => ({
    brewPath: '/opt/homebrew/bin/brew',
    brewVersion: 'Homebrew 7.0.21',
    prefix: '/opt/homebrew',
    cellar: '/opt/homebrew/Cellar',
    caskroom: '/opt/homebrew/Caskroom',
    installedFormulaCount: 4,
    installedCaskCount: 2,
    outdatedCount: 2,
    deprecatedCount: 1,
    disabledCount: 0,
    pinnedCount: 1,
    homebrewLastUpdated: '2026-12-01T09:00:00Z',
  }),
  'app.App.Search': (...args: unknown[]) => {
    const [query] = args as [string]
    const base = { desc: 'A search result', version: '1.0', homepage: 'https://example.com' }
    const flags = { deprecated: false, disabled: false, autoUpdates: false }
    return [
      { ...base, ...flags, name: query, isCask: false, tap: 'homebrew/core' },
      { ...base, ...flags, name: `${query}-app`, isCask: true, tap: 'someone/tap' },
    ]
  },
  'app.App.TryPlan': (...args: unknown[]) => {
    const [name, command, argLine, allowNetwork] = args as [string, string, string, boolean]
    if (command.includes('/'))
      throw new Error(`"${command}" isn't a command name. Give a name such as rg, without a path`)
    const words = ['brew', 'exec', `--formulae=${name}`, "'--sandbox=<temporary folder>'"]
    if (!allowNetwork) words.push('--deny-network')
    words.push('--', command || name, ...(argLine.trim() ? [argLine.trim()] : []))
    return {
      formula: name,
      command: command || name,
      args: [],
      argv: [],
      display: words.join(' '),
      sandboxed: true,
      denyNetwork: !allowNetwork,
    }
  },
  'app.App.TryCommands': (...args: unknown[]) => {
    const [name] = args as [string]
    // A few formulae whose program has another name, as the real app reads from the installed formula's bin folder.
    if (name === 'ripgrep') return { commands: ['rg'], default: 'rg', guessed: false }
    if (name === 'httpie') return { commands: ['http', 'httpie', 'https'], default: 'http', guessed: false }
    if (name === 'mystery') return { commands: [], default: 'mystery', guessed: true }
    return { commands: [name], default: name, guessed: false }
  },
  'app.App.TryRun': () => undefined,
  'app.App.TryCancel': () => true,
  'app.App.ScanProject': () => fakeProjectPlan(),
  'app.App.PickProjectFolder': () => '/Users/sam/Code/web-app',
  'app.App.PreviewProject': () => fakeProjectPreview(),
  'app.App.InstallProject': () => 'job-project',
  'app.App.PreviewInstall': () => fakeInstallPreview(),
  'app.App.InstallOptionChoices': (...args: unknown[]) => fakeInstallOptionChoices(String(args[0]), args[1] === true),
  'app.App.InstallCommandLine': (...args: unknown[]) =>
    fakeInstallCommandLine(args[0] as 'install', String(args[1]), args[2] === true, (args[3] as string[] | null) ?? []),
  'app.App.SavedInstallOptions': () => [],
  'app.App.ForgetInstallOptions': () => undefined,
  'app.App.PreviewInstallVulns': (names: unknown) =>
    Object.fromEntries((names as string[]).map((n) => [n, { state: 'checked', open: 0, patched: 0 }])),
  'app.App.CancelInstallPreview': () => undefined,
  'app.App.GitHubTokenStatus': () => ({ saved: false, last4: '' }),
  'app.App.SaveGitHubToken': () => ({ saved: true, last4: 'abcd' }),
  'app.App.RemoveGitHubToken': () => ({ saved: false, last4: '' }),
  'app.App.TestGitHubToken': (...args: unknown[]) => ({
    limit: args[0] ? 5000 : 60,
    remaining: args[0] ? 4998 : 57,
    resets: '2026-12-28T15:30:00Z',
    authenticated: !!args[0],
  }),
  'app.App.Diagnostics': () => fakeDiagnostics,
  'app.App.PreviewLookupsEnabled': () => true,
  'app.App.SetPreviewLookupsEnabled': () => null,
  'app.App.DiscoverEnabled': () => true,
  'app.App.SetDiscoverEnabled': () => null,
  'app.App.SearchPopularity': () => ({ 'formula:ripgrep': 10, 'cask:ripgrep-app': 5000 }),
  'app.App.Discover': (...args: unknown[]) => {
    const rising = args[0] === 'trending'
    const base = { desc: 'A package', version: '1.0', homepage: 'https://example.com', tap: 'homebrew/core' }
    const flags = { deprecated: false, disabled: false, autoUpdates: false }
    return {
      stale: false,
      fetchedAt: '2026-12-27T01:00:00Z',
      items: [
        {
          ...base,
          ...flags,
          name: rising ? 'newtool' : 'node',
          isCask: false,
          installs: 527093,
          growth: rising ? 410 : 0,
        },
        {
          ...base,
          ...flags,
          name: rising ? 'fresh-app' : 'visual-studio-code',
          isCask: true,
          installs: 149067,
          growth: rising ? 120 : 0,
        },
      ],
    }
  },
  'app.App.Providers': (...args: unknown[]) =>
    args[0] === 'convert'
      ? [
          {
            name: 'imagemagick',
            isCask: false,
            desc: 'Tools and libraries to manipulate images',
            version: '7.1.2',
            homepage: 'https://imagemagick.org',
            tap: 'homebrew/core',
            deprecated: false,
            disabled: false,
            autoUpdates: false,
          },
        ]
      : [],
  'app.App.Taps': () => fakeTaps,
  'app.App.TapAdd': jobId,
  'app.App.RepairTaps': jobId,
  'app.App.RunSetup': jobId,
  'app.App.CoreTapped': () => false,
  'app.App.TapCore': jobId,
  'app.App.UntapCore': jobId,
  'app.App.InstallVersion': jobId,
  'app.App.ChatSettings': () => ({ enabled: false, agent: '' }),
  'app.App.AssistantAgents': () => [],
  'app.App.CustomAssistants': () => [],
  'app.App.HouseRules': () => ({ rules: [], on: true, maxRules: 20, maxLength: 200 }),
  'app.App.SetHouseRules': (rules: unknown, on: unknown) => ({
    rules: Array.isArray(rules) ? rules : [],
    on: on !== false,
    maxRules: 20,
    maxLength: 200,
  }),
  'app.App.AssistantInstallOptions': () => [
    { id: 'gemini', name: 'Gemini CLI', formula: 'gemini-cli' },
    { id: 'opencode', name: 'OpenCode', formula: 'opencode' },
  ],
  'app.App.Uninstall': jobId,
  'app.App.AssistantActivity': () => [
    {
      time: new Date(Date.now() - 60_000).toISOString(),
      assistant: 'Claude (claude-code)',
      tool: 'package_info',
      asked: '{"name":"wget"}',
      outcome: 'answered',
    },
    {
      time: new Date(Date.now() - 3_600_000).toISOString(),
      assistant: 'Cursor',
      tool: 'list_leftovers',
      outcome: 'off',
    },
  ],
  'app.App.ClearAssistantActivity': () => null,
  'app.App.AssistantSetup': () => ({
    path: '/Applications/mead.app/Contents/MacOS/mead',
    command: '/Applications/mead.app/Contents/MacOS/mead --mcp',
    permissions: {
      enabled: true,
      tools: { list_leftovers: false, job_log: false },
      shareNotes: true,
      otherTaps: false,
    },
    readTools: [
      'list_installed',
      'list_updates',
      'search',
      'package_info',
      'check_vulnerabilities',
      'verify_packages',
      'find_broken_packages',
      'check_tools',
      'list_recent_changes',
      'list_services',
      'run_doctor',
      'plan_upgrade',
      'plan_install',
      'propose_try',
      'check_app_signature',
      'why_installed',
      'disk_usage',
      'list_leftovers',
      'cleanup_suggestions',
      'list_collections',
      'make_brewfile',
      'check_brewfile',
      'list_snapshots',
      'diff_snapshot',
      'house_rules',
      'job_log',
      'release_notes',
      'homebrew_health',
    ],
    changeTools: [
      'install',
      'upgrade',
      'uninstall',
      'reinstall',
      'restart_service',
      'install_version',
      'set_note',
      'set_tags',
      'snooze',
      'unsnooze',
    ],
    homebrewServer: [],
  }),
  'app.App.SetAssistantPermissions': () => undefined,
  'app.App.CopyText': () => true,
  'app.App.DoctorWarnings': () => [
    {
      text: 'Some kegs in your Cellar are not linked.\nFormulae that depend on them will fail to build or run.\n\nRun `brew link` on these:\n  jq',
      check: 'check_for_unlinked_but_not_keg_only',
      fix: { kind: 'link', names: ['jq'] },
    },
    { text: 'Homebrew\'s "bin" was not found in your PATH.', check: 'check_user_path_2' },
    { text: 'Something Homebrew added after this version of mead.', check: '' },
  ],
  'app.App.MacOutlook': () => ({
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
  'app.App.ArmMove': () => armNothing,
  'app.App.VersionManagers': () => [],
  'app.App.SetupCheck': () => setupFine,
  'app.App.SetupChecklistSeen': () => true,
  'app.App.MarkSetupChecklistSeen': () => undefined,
  'app.App.BrokenPackages': () => [{ name: 'ffmpeg', missing: ['/opt/homebrew/opt/x265/lib/libx265.215.dylib'] }],
  'app.App.RemoveCaskEntry': jobId,
  'app.App.CheckCasks': () => ({
    checked: 14,
    issues: [
      {
        name: 'firefox',
        kind: 'missing-app',
        version: '134.0',
        missing: ['/Applications/Firefox.app'],
        folder: '/Applications',
        uninstallSteps: ['quit: org.mozilla.firefox'],
        skipped: false,
      },
      {
        name: 'alfred',
        kind: 'renamed',
        version: '5.8.1,2349',
        missing: ['/Applications/Alfred 5.app'],
        folder: '/Applications',
        renamedTo: '/Applications/Alfred 6.app',
        onDisk: '6.0.3',
        caskVersion: '6.0.3,2410',
        caskMatches: true,
        canRemoveEntry: true,
        uninstallSteps: [],
        skipped: false,
      },
      {
        name: 'zoom',
        kind: 'version-differs',
        version: '5.8.1,2349',
        missing: [],
        folder: '',
        onDisk: '6.1',
        expected: '6.0',
        uninstallSteps: [],
        skipped: false,
      },
    ],
  }),
  'app.App.SetCaskSkipped': () => undefined,
  'app.App.FormulaCommands': (...args: unknown[]) => {
    const [name] = args as [string]
    return {
      installed: true,
      commands: [{ name, path: `/opt/homebrew/opt/${name}/bin/${name}`, onPath: true, line: name }],
      kegOnly: false,
      isService: false,
    }
  },
  'app.App.OpenCommandInTerminal': () => undefined,
  'app.App.ResetHomebrew': jobId,
  'app.App.ResetTargets': () => [
    { name: 'homebrew', hasChanges: false },
    { name: 'hashicorp/tap', hasChanges: true },
  ],
  'app.App.TapAddFrom': jobId,
  'app.App.CheckTapURL': () => 'password',
  'app.App.TapTrust': jobId,
  'app.App.TapUntrust': jobId,
  'app.App.ListTrust': () => fakeTrust,
  'app.App.TrustAdd': jobId,
  'app.App.TrustRemove': jobId,
  'app.App.Services': () => [
    {
      name: 'redis',
      status: 'started',
      user: 'sam',
      running: true,
      pid: 4242,
      registered: true,
      file: '/opt/homebrew/opt/redis/sh.brew.redis.plist',
    },
    { name: 'nginx', status: 'none', user: '', running: false, pid: 0, registered: false },
    {
      name: 'postgresql@17',
      status: 'error',
      user: 'sam',
      running: false,
      pid: 0,
      exitCode: 1,
      registered: true,
      command: '/opt/homebrew/opt/postgresql@17/bin/postgres -D /opt/homebrew/var/postgresql@17',
      workingDir: '/opt/homebrew',
      logPath: '/opt/homebrew/var/log/postgresql@17.log',
      errorLogPath: '/opt/homebrew/var/log/postgresql@17.log',
    },
  ],
  'app.App.ServiceStart': jobId,
  'app.App.ServiceRun': jobId,
  'app.App.ServiceStop': jobId,
  'app.App.ServiceKill': jobId,
  'app.App.RevealServiceFile': () => undefined,
  'app.App.ServiceRestart': jobId,
  'app.App.ServiceEnv': () => ({ path: '~/.homebrew/services/redis.env', text: '', exists: false }),
  'app.App.SetServiceEnv': () => undefined,
  'app.App.ServiceLog': () => ({
    text: 'LOG:  starting PostgreSQL 17.6\nFATAL:  lock file "postmaster.pid" already exists\n',
    truncated: true,
  }),
  'app.App.GetCollections': () => [
    { name: 'Web', description: 'Tools for web work', packages: [{ name: 'node', isCask: false }] },
    { name: 'Browsers', description: 'A few browsers', packages: [{ name: 'firefox', isCask: true }] },
  ],
  'app.App.GetUserData': () => ({
    favorites: {},
    tags: {},
    notes: {},
    snoozed: {},
    settings: { caskAppDir: '' },
    history: [
      { time: '2026-12-01T09:00:00Z', action: 'install', name: 'git', isCask: false, success: true },
      { time: '2026-12-01T10:00:00Z', action: 'upgrade', name: 'firefox', isCask: true, success: false },
    ],
  }),
  'app.App.BrewSettings': () => ({
    path: '~/.homebrew/brew.env',
    settings: [
      { name: 'HOMEBREW_NO_INSTALL_CLEANUP', value: '1', enabled: true, inUserFile: true, lockedBy: '' },
      { name: 'HOMEBREW_CLEANUP_MAX_AGE_DAYS', value: '', enabled: false, inUserFile: false, lockedBy: '' },
      { name: 'HOMEBREW_NO_UPGRADE_QUIT_CASKS', value: '', enabled: false, inUserFile: false, lockedBy: '' },
      { name: 'HOMEBREW_BOTTLE_DOMAIN', value: '', enabled: false, inUserFile: false, lockedBy: '' },
      { name: 'HOMEBREW_API_DOMAIN', value: '', enabled: false, inUserFile: false, lockedBy: '' },
      { name: 'HOMEBREW_BREW_GIT_REMOTE', value: '', enabled: false, inUserFile: false, lockedBy: '' },
      { name: 'https_proxy', value: '', enabled: false, inUserFile: false, lockedBy: '' },
      { name: 'all_proxy', value: '', enabled: false, inUserFile: false, lockedBy: '' },
    ],
  }),
  'app.App.AnalyticsEnabled': () => true,
  'app.App.MenuBarStatus': () => ({ available: true, enabled: true }),
  'app.App.SetMenuBarEnabled': () => undefined,
  'app.App.ScanAdoptableApps': () => [
    {
      appName: 'VLC',
      appPath: '/Applications/VLC.app',
      caskToken: 'vlc',
      caskDesc: 'Multimedia player',
      caskVersion: '3.0.21',
      installedVersion: '3.0.20',
      matchConfidence: 'high',
      possibleDowngrade: false,
      isAppStoreApp: false,
    },
  ],
  'app.App.MasAvailable': () => true,
  'app.App.MasList': () => [
    { id: '497799835', name: 'Xcode', installedVersion: '27.0', latestVersion: '27.1', outdated: true },
    { id: '409183694', name: 'Keynote', installedVersion: '15.0', outdated: false },
  ],
  'app.App.MasOutdated': () => [
    { id: '497799835', name: 'Xcode', installedVersion: '27.0', latestVersion: '27.1', outdated: true },
  ],
  'app.App.MasSearch': (...args: unknown[]) =>
    String(args[0]).toLowerCase().includes('none')
      ? []
      : [
          { id: '409183694', name: 'Keynote', version: '15.0', price: 'Free', free: true },
          {
            id: '1444383602',
            name: 'Goodnotes 6: AI Notes & Docs With A Very Long Name That Keeps Going',
            version: '6.4',
            price: '£9.99',
            free: false,
          },
          { id: '640199958', name: 'Apple Developer', version: '11.1.2', price: 'Free', free: true },
        ],
  'app.App.MasInstall': () => 'job-mas-install',
  'app.App.MasUninstall': () => 'job-mas-uninstall',
  'app.App.TouchIDSudoStatus': () => ({ available: true, enabled: false }),
  'app.App.ScanVulnerabilities': () => [
    {
      name: 'openssl@3',
      isCask: false,
      version: '3.5.0',
      skipped: false,
      patched: [],
      open: [{ id: 'CVE-2026-0001', severity: 'high', summary: 'An example', aliases: [], fixedVersions: ['3.5.1'] }],
    },
  ],
  'app.App.RescanVulnerabilities': () => [],
  'app.App.UpgradeFormulae': () => 'story-job',
  'app.App.FindDuplicates': () => [],
  'app.App.RunningApps': () => [],
  'app.App.RunningAppsForUpgradeAll': () => [],
  'app.App.QuitApps': () => ({ asked: [], stillOpen: [] }),
  'app.App.TrashDuplicateApp': () => undefined,
  'app.App.FindAppFiles': () => [
    {
      path: '/Users/you/Library/Application Support/Code',
      sizeBytes: 412000000,
      sizeHuman: '393 MB',
      needsAdmin: false,
    },
    {
      path: '/Users/you/Library/Caches/com.microsoft.VSCode',
      sizeBytes: 52000000,
      sizeHuman: '50 MB',
      needsAdmin: false,
    },
    {
      path: '/Library/LaunchDaemons/com.microsoft.VSCode.plist',
      sizeBytes: 1200,
      sizeHuman: '1.2 KB',
      needsAdmin: true,
    },
  ],
  'app.App.TrashAppFiles': () => undefined,
  'app.App.VerifyPackages': () => [
    { name: 'jq', version: '1.8.2', status: 'verified' },
    { name: 'openssl@3', version: '3.5.0', status: 'verified' },
    {
      name: 'oddtool',
      version: '2.1',
      status: 'failed',
      reason: "The attestation's subject does not match the bottle's checksum.",
    },
    { name: 'terraform', version: '1.9.0', status: 'otherTap' },
  ],
  'app.App.Missing': () => [],
  'app.App.GetCacheInfo': () => ({ path: '~/Library/Caches/Homebrew', sizeBytes: 1200000000, sizeHuman: '1.2 GB' }),
  'app.App.LargestInstalledPackages': () => [{ name: 'node', isCask: false, sizeBytes: 90000000, sizeHuman: '90 MB' }],
  'app.App.CleanupSuggestions': () => {
    const now = Math.floor(Date.now() / 1000)
    const day = 86400
    return {
      suggestions: [
        {
          name: 'plex',
          isCask: true,
          desc: 'Media server',
          reason: 'neverOpened',
          why: '',
          installedAt: now - 126 * day,
          lastUsedAt: 0,
          lastUsedSource: '',
          leaf: false,
          sizeBytes: 645_000_000,
          sizeHuman: '615.5 MiB',
        },
        {
          name: 'postgresql@16',
          isCask: false,
          desc: 'Object-relational database system',
          reason: 'unused',
          why: '',
          installedAt: now - 400 * day,
          lastUsedAt: now - 230 * day,
          lastUsedSource: 'binary',
          leaf: true,
          sizeBytes: 73_000_000,
          sizeHuman: '69.8 MiB',
        },
        {
          name: 'libiconv',
          isCask: false,
          desc: '',
          reason: 'orphan',
          why: '',
          installedAt: now - 55 * day,
          lastUsedAt: 0,
          lastUsedSource: '',
          leaf: true,
          sizeBytes: 2_900_000,
          sizeHuman: '2.8 MiB',
        },
      ],
      totalBytes: 720_900_000,
      totalHuman: '687.5 MiB',
      excluded: [
        { name: 'graphviz', isCask: false, reason: 'needed', by: ['plantuml'] },
        { name: 'wget', isCask: false, reason: 'brewfile', by: [] },
      ],
      checked: 227,
      noEvidence: 66,
      spotlight: true,
      generatedAt: now,
    }
  },
  'app.App.Leaves': () => ['git', 'node'],
  'app.App.Config': () => 'HOMEBREW_VERSION: 7.0.21',
  'app.App.CaskIcon': () => '',
  'app.App.MasAppIcon': () => '',
  'app.App.GistLogs': () => 'https://gist.github.com/example/story-fixture',
  'app.App.ExportDependencyGraphPNG': () => undefined,
  // Matches this platform's real behavior today (see internal/platform's
  // darwin.go) -- stories that want to demonstrate Linux's gated behavior
  // seed the shared capabilitiesSignal directly instead (see
  // Sidebar.stories.tsx), the same way CommandPalette.stories.tsx seeds
  // installedPackagesSignal directly rather than overriding this mock.
  'app.App.LocalDataPath': () => '~/Library/Application Support/mead/store.json',
  'app.App.Capabilities': () => ({
    hasGatekeeper: true,
    hasAppStore: true,
    hasTimeMachine: true,
    hasTouchID: true,
    hasAppAdoption: true,
    hasAppBundles: true,
    hasFinder: true,
    hasFloatingTitleBar: true,
    hasCmdModifierKey: true,
  }),
}
