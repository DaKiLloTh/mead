import * as bindings from '../../bindings/mead/internal/app/app'
import type * as app from '../../bindings/mead/internal/app/models'
import type * as armmove from '../../bindings/mead/internal/armmove/models'
import type * as ghtoken from '../../bindings/mead/internal/ghtoken/models'
import type * as failexplain from '../../bindings/mead/internal/failexplain/models'
import type * as envsync from '../../bindings/mead/internal/envsync/models'
import type * as intelbrew from '../../bindings/mead/internal/intelbrew/models'
import type * as assistant from '../../bindings/mead/internal/assistant/models'
import type * as brew from '../../bindings/mead/internal/brew/models'
import type * as cleanup from '../../bindings/mead/internal/cleanup/models'
import type * as mcpserver from '../../bindings/mead/internal/mcpserver/models'
import type * as installpreview from '../../bindings/mead/internal/installpreview/models'
import type * as projectscan from '../../bindings/mead/internal/projectscan/models'
import type * as menubar from '../../bindings/mead/internal/menubar/models'
import type * as move from '../../bindings/mead/internal/move/models'
import type * as menus from '../../bindings/mead/internal/menus/models'
import type * as runningapps from '../../bindings/mead/internal/runningapps/models'
import type * as releasenotes from '../../bindings/mead/internal/releasenotes/models'
import type * as platform from '../../bindings/mead/internal/platform/models'
import type * as snapshots from '../../bindings/mead/internal/snapshots/models'
import type * as setupcheck from '../../bindings/mead/internal/setupcheck/models'
import type * as security from '../../bindings/mead/internal/security/models'
import type * as store from '../../bindings/mead/internal/store/models'
import type * as trytool from '../../bindings/mead/internal/trytool/models'
import type * as toolbar from '../../bindings/mead/internal/toolbar/models'
import type * as touchid from '../../bindings/mead/internal/touchid/models'
import { adapt, type Plain } from './bindings'
import type { ChatEvent } from './assistantChat'

const App = adapt(bindings)

/** What internal/failexplain says about a failed job. See lib/failExplain.ts for the kinds the UI knows. */
export type FailExplanation = Plain<failexplain.Explanation>
export type ChatAgent = Plain<assistant.Agent>
export type CustomAgent = Plain<store.CustomAgent>
export type CheckResult = Plain<assistant.CheckResult>
export type AssistantSaveResult = Plain<app.AssistantSaveResult>
export type AssistantInstall = Plain<app.AssistantInstall>
export type ChatSettings = Plain<app.ChatSettings>
export type HouseRules = Plain<app.HouseRules>
export type BrewSettings = Plain<brew.Settings>
export type Greedy = Plain<brew.Greedy>
export type PlannedUpgrade = Plain<brew.PlannedUpgrade>
export type UpgradePlan = Plain<brew.UpgradePlan>
export type TryPlan = Plain<trytool.Plan>
export type TryCommands = Plain<trytool.CommandChoices>
export type ProjectPlan = Plain<projectscan.Plan>
export type ProjectItem = Plain<projectscan.Item>
/** The brew commands that take install options. */
export type InstallCommand = 'install' | 'reinstall'
export type InstallOption = Plain<brew.InstallOption>
export type InstallPreview = Plain<installpreview.Preview>
export type InstallPreviewItem = Plain<installpreview.Item>
export type InstallPreviewBytes = Plain<installpreview.Bytes>
export type InstallPreviewVulns = Plain<installpreview.Vulns>
export type ResetTarget = Plain<brew.ResetTarget>
export type DoctorWarning = Plain<brew.DoctorWarning>
export type BrokenPackage = Plain<brew.BrokenPackage>
export type CaskCheck = Plain<brew.CaskCheck>
export type CaskIssue = Plain<brew.CaskIssue>
export type FormulaCommands = Plain<trytool.FormulaCommands>
export type FormulaCommand = Plain<trytool.FormulaCommand>
export type SetupReport = Plain<setupcheck.Report>
export type SetupCheck = Plain<setupcheck.Check>
export type SetupCommand = Plain<setupcheck.Command>
export type SetupShadow = Plain<setupcheck.Shadow>
export type ArmMoveReport = Plain<armmove.Report>
export type ArmMoveCommand = Plain<armmove.Command>
export type ArmMoveBottle = Plain<armmove.Bottle>
export type ArmMoveSize = Plain<app.ArmMoveSizeResult>
export type IntelFormula = Plain<intelbrew.Formula>
export type VersionManager = Plain<envsync.Manager>
export type VersionManagerKeg = Plain<envsync.Keg>
export type MacOutlook = Plain<brew.Outlook>
export type OutlookPackage = Plain<brew.OutlookPackage>
export type ServiceLog = Plain<brew.ServiceLog>
export type ServiceEnv = Plain<brew.ServiceEnv>
export type BrewPackage = Plain<brew.BrewPackage>
export type Deprecation = Plain<brew.Deprecation>
export type CacheInfo = Plain<brew.CacheInfo>
export type OutdatedPackage = Plain<brew.OutdatedPackage>
export type GitHubTokenStatus = Plain<app.GitHubTokenStatus>
export type GitHubLimit = Plain<ghtoken.Limit>
export type DiagnosticsReport = Plain<app.DiagnosticsReport>
export type ReleaseNotes = Plain<releasenotes.Notes>
export type Release = Plain<releasenotes.Release>
export type SearchResult = Plain<brew.SearchResult>
export type DiscoverResult = Plain<app.DiscoverResult>
export type Service = Plain<brew.Service>
export type SystemInfo = Plain<brew.SystemInfo>
export type UserData = Plain<store.UserData>
export type HistoryEntry = Plain<store.HistoryEntry>
export type VulnResult = Plain<security.VulnResult>
export type Vulnerability = Plain<security.Vulnerability>
export type VulnSeverity = 'critical' | 'high' | 'medium' | 'low' | 'unknown'
export type SecurityInfo = Plain<security.SecurityInfo>
export type AdoptCandidate = Plain<brew.AdoptCandidate>
export type DuplicateGroup = Plain<brew.DuplicateGroup>
export type DuplicateItem = Plain<brew.DuplicateItem>
export type RunningApp = Plain<runningapps.App>
export type QuitResult = Plain<runningapps.QuitResult>
export type VerifyResult = Plain<brew.VerifyResult>
export type MasApp = Plain<brew.MasApp>
export type MasSearchResult = Plain<brew.MasSearchResult>
export type Collection = Plain<brew.Collection>
export type Tap = Plain<brew.Tap>
export type TrustEntry = Plain<brew.TrustEntry>
export type TrustList = Plain<brew.TrustList>
export type TrustKind = `${brew.TrustKind}`
export type BundleCleanupItem = Plain<brew.BundleCleanupItem>
export type BundleEntryType =
  'formula' | 'cask' | 'tap' | 'mas' | 'vscode' | 'go' | 'cargo' | 'uv' | 'flatpak' | 'winget' | 'krew' | 'npm'
export type BrewfileEntry = Plain<brew.BrewfileEntry>
export type BrewfileDiff = Plain<brew.BrewfileDiff>
export type BrewfileInfo = Plain<app.BrewfileInfo>
export type MoveExportSummary = Plain<app.MoveExportSummary>
export type MovePlan = Plain<move.Plan>
export type SnapshotInfo = Plain<snapshots.Info>
export type SnapshotDiff = Plain<snapshots.Diff>
export type SnapshotItem = Plain<snapshots.Item>
export type SnapshotUpdate = Plain<snapshots.Update>
export type SnapshotRestore = Plain<app.SnapshotRestore>
export type SnapshotSettings = Plain<app.SnapshotSettings>
export type MoveSummary = Plain<move.Summary>
export type PackageSize = Plain<brew.PackageSize>
export type CleanupReport = Plain<cleanup.Report>
export type CleanupSuggestion = Plain<cleanup.Suggestion>
export type CleanupExclusion = Plain<cleanup.Exclusion>
export type TouchIDStatus = Plain<touchid.Status>
export type MenuBarStatus = Plain<menubar.Status>
export type AssistantSetup = Plain<app.AssistantSetup>
export type AssistantActivity = Plain<mcpserver.Activity>
export type MenuBarLabels = Plain<app.MenuBarLabels>
export type Capabilities = Plain<platform.Capabilities>
export type MenuItem = Plain<menus.Item>
export type ToolbarState = Plain<toolbar.State>
export type DependencyGraph = Plain<brew.DependencyGraph>
export type DependencyNode = Plain<brew.DependencyNode>
export type DependencyEdge = Plain<brew.DependencyEdge>
export type LeftoverItem = Plain<security.LeftoverItem>
export type AppFile = Plain<security.AppFile>
export type LeftoverKind = 'applicationSupport' | 'caches' | 'preferences' | 'logs' | 'savedState'
export type PreInstallSecurityInfo = Plain<security.PreInstallSecurityInfo>
export type ContainerKind = 'dmg' | 'pkg' | 'zip' | 'unknown'

export const api = {
  getSystemInfo: () => App.GetSystemInfo(),
  capabilities: () => App.Capabilities(),
  setUpdates: (names: string[]) => App.SetUpdates(names),
  setMenuBarLabels: (labels: MenuBarLabels) => App.SetMenuBarLabels(labels),
  setMenuBar: (items: MenuItem[]) => App.SetMenuBar(items),
  showContextMenu: (items: MenuItem[], x: number, y: number) => App.ShowContextMenu(items, x, y),
  notifyJobDone: (id: string, title: string, body: string) => App.NotifyJobDone(id, title, body),
  openPackageWindow: (name: string, isCask: boolean) => App.OpenPackageWindow(name, isCask),
  setToolbar: (state: ToolbarState) => App.SetToolbar(state),
  listInstalled: () => App.ListInstalled(),
  getInfo: (name: string, isCask: boolean) => App.GetInfo(name, isCask),
  search: (query: string, desc = false) => App.Search(query, desc),
  providers: (command: string) => App.Providers(command),
  releaseNotes: (name: string, isCask: boolean) => App.ReleaseNotes(name, isCask),
  outdated: (greedy: Greedy = { autoUpdates: false, latest: false }) => App.Outdated(greedy),
  missing: () => App.Missing(),
  taps: () => App.Taps(),
  services: () => App.Services(),
  leaves: () => App.Leaves(),
  uses: (name: string) => App.Uses(name),
  deps: (name: string, isCask: boolean) => App.Deps(name, isCask),
  depsGraph: (name: string, isCask: boolean) => App.DepsGraph(name, isCask),
  exportDependencyGraphPNG: (name: string, pngDataURL: string) => App.ExportDependencyGraphPNG(name, pngDataURL),
  cacheInfo: () => App.GetCacheInfo(),
  largestInstalledPackages: () => App.LargestInstalledPackages(),
  cleanupSuggestions: () => App.CleanupSuggestions(),
  config: () => App.Config(),

  install: (name: string, isCask: boolean) => App.Install(name, isCask),
  uninstall: (name: string, isCask: boolean, zap = false, force = false) => App.Uninstall(name, isCask, zap, force),
  uninstallElevated: (name: string, isCask: boolean, zap = false, force = false) =>
    App.UninstallElevated(name, isCask, zap, force),
  reinstall: (name: string, isCask: boolean) => App.Reinstall(name, isCask),
  installWith: (name: string, isCask: boolean, options: string[]) => App.InstallWith(name, isCask, options),
  reinstallWith: (name: string, isCask: boolean, options: string[]) => App.ReinstallWith(name, isCask, options),
  installOptionChoices: (command: InstallCommand, isCask: boolean) => App.InstallOptionChoices(command, isCask),
  installCommandLine: (command: InstallCommand, name: string, isCask: boolean, options: string[]) =>
    App.InstallCommandLine(command, name, isCask, options),
  savedInstallOptions: (command: InstallCommand, name: string, isCask: boolean) =>
    App.SavedInstallOptions(command, name, isCask),
  forgetInstallOptions: (command: InstallCommand, name: string, isCask: boolean) =>
    App.ForgetInstallOptions(command, name, isCask),
  migrateRenamed: (oldName: string, isCask: boolean) => App.MigrateRenamed(oldName, isCask),
  upgrade: (name: string, isCask: boolean) => App.Upgrade(name, isCask),
  upgradeFormulae: (names: string[]) => App.UpgradeFormulae(names),
  upgradeAll: (greedy: Greedy = { autoUpdates: false, latest: false }) => App.UpgradeAll(greedy),
  intelNotice: () => App.IntelNotice(),
  dismissIntelNotice: () => App.DismissIntelNotice(),
  damagedStore: () => App.DamagedStore(),
  discover: (kind: 'popular' | 'trending') => App.Discover(kind),
  searchPopularity: () => App.SearchPopularity(),
  discoverEnabled: () => App.DiscoverEnabled(),
  setDiscoverEnabled: (on: boolean) => App.SetDiscoverEnabled(on),
  includeCasks: () => App.IncludeCasks(),
  setIncludeCasks: (greedy: Greedy) => App.SetIncludeCasks(greedy),
  tryPlan: (name: string, command: string, argLine: string, allowNetwork: boolean) =>
    App.TryPlan(name, command, argLine, allowNetwork),
  tryCommands: (name: string) => App.TryCommands(name),
  tryRun: (id: string, name: string, command: string, argLine: string, allowNetwork: boolean) =>
    App.TryRun(id, name, command, argLine, allowNetwork),
  tryCancel: (id: string) => App.TryCancel(id),
  scanProject: (path: string) => App.ScanProject(path),
  pickProjectFolder: () => App.PickProjectFolder(),
  previewProject: (names: string[]) => App.PreviewProject(names),
  installProject: (path: string, names: string[], writeBrewfile: boolean) =>
    App.InstallProject(path, names, writeBrewfile),
  previewInstall: (name: string, isCask: boolean) => App.PreviewInstall(name, isCask),
  previewInstallVulns: (names: string[]) => App.PreviewInstallVulns(names),
  cancelInstallPreview: () => App.CancelInstallPreview(),
  previewLookupsEnabled: () => App.PreviewLookupsEnabled(),
  setPreviewLookupsEnabled: (on: boolean) => App.SetPreviewLookupsEnabled(on),
  previewUpgradeAll: (greedy: Greedy) => App.PreviewUpgradeAll(greedy),
  cancelUpgradePreview: () => App.CancelUpgradePreview(),
  update: () => App.Update(),
  updateQuiet: () => App.UpdateQuiet(),
  cleanup: (dryRun: boolean) => App.Cleanup(dryRun),
  clearCache: () => App.ClearCache(),
  doctor: () => App.Doctor(),
  doctorWarnings: async (): Promise<DoctorWarning[]> => (await App.DoctorWarnings()) ?? [],
  applyDoctorFix: (kind: string, names: string[]) => App.ApplyDoctorFix(kind, names),
  repairTaps: () => App.RepairTaps(),
  runSetup: (name: string) => App.RunSetup(name),
  coreTapped: () => App.CoreTapped(),
  tapCore: () => App.TapCore(),
  untapCore: () => App.UntapCore(),
  installVersion: (name: string, version: string) => App.InstallVersion(name, version),
  chatSettings: () => App.ChatSettings(),
  setChatSettings: (s: ChatSettings) => App.SetChatSettings(s),
  houseRules: () => App.HouseRules(),
  setHouseRules: (rules: string[], on: boolean) => App.SetHouseRules(rules, on),
  assistantAgents: async (): Promise<ChatAgent[]> => (await App.AssistantAgents()) ?? [],
  customAssistants: async (): Promise<CustomAgent[]> => (await App.CustomAssistants()) ?? [],
  pickAssistantProgram: () => App.PickAssistantProgram(),
  checkAssistant: (a: CustomAgent) => App.CheckAssistant(a),
  saveAssistant: (a: CustomAgent, force: boolean) => App.SaveAssistant(a, force),
  removeAssistant: (id: string) => App.RemoveAssistant(id),
  assistantInstallOptions: async (): Promise<AssistantInstall[]> => (await App.AssistantInstallOptions()) ?? [],
  installAssistant: (id: string) => App.InstallAssistant(id),
  assistantStart: (agent: string) => App.AssistantStart(agent),
  assistantSend: (text: string) => App.AssistantSend(text),
  assistantAsk: (text: string, screen: string) => App.AssistantAsk(text, screen),
  uiReport: (id: number, ok: boolean, message: string) => App.UIReport(id, ok, message),
  assistantCancel: () => App.AssistantCancel(),
  assistantStop: () => App.AssistantStop(),
  assistantChat: async () => {
    const c = await App.AssistantChat()
    return { ...c, events: (c.events ?? []) as unknown as ChatEvent[] }
  },
  assistantSetup: () => App.AssistantSetup(),
  setAssistantPermissions: (p: AssistantSetup['permissions']) => App.SetAssistantPermissions(p),
  assistantActivity: async (): Promise<AssistantActivity[]> => (await App.AssistantActivity()) ?? [],
  clearAssistantActivity: () => App.ClearAssistantActivity(),
  copyText: (text: string) => App.CopyText(text),
  githubTokenStatus: () => App.GitHubTokenStatus(),
  saveGithubToken: (token: string) => App.SaveGitHubToken(token),
  removeGithubToken: () => App.RemoveGitHubToken(),
  testGithubToken: (token: string) => App.TestGitHubToken(token),
  diagnostics: (jobId: string) => App.Diagnostics(jobId),
  brokenPackages: (names: string[]) => App.BrokenPackages(names),
  checkCasks: () => App.CheckCasks(),
  removeCaskEntry: (name: string) => App.RemoveCaskEntry(name),
  setCaskSkipped: (name: string, skip: boolean) => App.SetCaskSkipped(name, skip),
  formulaCommands: (name: string) => App.FormulaCommands(name),
  openCommandInTerminal: (name: string, command: string) => App.OpenCommandInTerminal(name, command),
  macOutlook: () => App.MacOutlook(),
  setupCheck: () => App.SetupCheck(),
  setupChecklistSeen: () => App.SetupChecklistSeen(),
  markSetupChecklistSeen: () => App.MarkSetupChecklistSeen(),
  resetTargets: () => App.ResetTargets(),
  resetHomebrew: (names: string[], discard: boolean) => App.ResetHomebrew(names, discard),
  pin: (name: string, isCask = false) => App.Pin(name, isCask),
  unpin: (name: string, isCask = false) => App.Unpin(name, isCask),
  brewSettings: () => App.BrewSettings(),
  setBrewSetting: (name: string, value: string) => App.SetBrewSetting(name, value),
  resetBrewSetting: (name: string) => App.ResetBrewSetting(name),
  setKeep: (name: string, keep: boolean) => App.SetKeep(name, keep),
  linkPreview: (name: string) => App.LinkPreview(name),
  link: (name: string, overwrite: boolean, force: boolean) => App.Link(name, overwrite, force),
  unlink: (name: string) => App.Unlink(name),
  tapAdd: (name: string) => App.TapAdd(name),
  checkTapUrl: (address: string) => App.CheckTapURL(address),
  tapAddFrom: (name: string, address: string, change: boolean) => App.TapAddFrom(name, address, change),
  tapRemove: (name: string) => App.TapRemove(name),
  tapTrust: (name: string) => App.TapTrust(name),
  tapUntrust: (name: string) => App.TapUntrust(name),
  listTrust: () => App.ListTrust(),
  trustAdd: (kind: TrustKind, name: string) => App.TrustAdd(kind, name),
  trustRemove: (kind: TrustKind, name: string) => App.TrustRemove(kind, name),
  tapRemoveForce: (name: string) => App.TapRemoveForce(name),
  serviceStart: (name: string) => App.ServiceStart(name),
  serviceRun: (name: string) => App.ServiceRun(name),
  serviceLog: (name: string, errorLog: boolean) => App.ServiceLog(name, errorLog),
  serviceEnv: (name: string) => App.ServiceEnv(name),
  setServiceEnv: (name: string, text: string) => App.SetServiceEnv(name, text),
  revealServiceLog: (name: string, errorLog: boolean) => App.RevealServiceLog(name, errorLog),
  serviceStop: (name: string) => App.ServiceStop(name),
  serviceKill: (name: string) => App.ServiceKill(name),
  revealServiceFile: (name: string) => App.RevealServiceFile(name),
  serviceRestart: (name: string) => App.ServiceRestart(name),
  servicesCleanup: () => App.ServicesCleanup(),
  cancelJob: (id: string) => App.CancelJob(id),
  explainJob: (id: string) => App.ExplainJob(id),
  runJobNext: (id: string) => App.RunJobNext(id),
  sendJobInput: (id: string, text: string) => App.SendJobInput(id, text),
  touchIDSudoStatus: () => App.TouchIDSudoStatus(),
  startTouchIDSudoSetup: () => App.StartTouchIDSudoSetup(),
  menuBarStatus: () => App.MenuBarStatus(),
  setMenuBarEnabled: (on: boolean) => App.SetMenuBarEnabled(on),

  autoremove: (dryRun: boolean) => App.Autoremove(dryRun),

  // user data
  getUserData: () => App.GetUserData(),
  toggleFavorite: (name: string, isCask: boolean) => App.ToggleFavorite(name, isCask),
  setTags: (name: string, isCask: boolean, tags: string[]) => App.SetTags(name, isCask, tags),
  setNote: (name: string, isCask: boolean, note: string) => App.SetNote(name, isCask, note),
  snoozePackage: (name: string, isCask: boolean, days: number) => App.SnoozePackage(name, isCask, days),
  unsnoozePackage: (name: string, isCask: boolean) => App.UnsnoozePackage(name, isCask),
  clearHistory: () => App.ClearHistory(),

  // security
  scanVulnerabilities: () => App.ScanVulnerabilities(),
  rescanVulnerabilities: (names: string[]) => App.RescanVulnerabilities(names),
  inspectCaskSecurity: (name: string) => App.InspectCaskSecurity(name),
  inspectCaskBeforeInstall: (name: string) => App.InspectCaskBeforeInstall(name),
  removeQuarantine: (name: string) => App.RemoveQuarantine(name),

  // adopt & duplicates
  scanAdoptableApps: () => App.ScanAdoptableApps(),
  adoptCask: (name: string, force: boolean) => App.AdoptCask(name, force),
  findDuplicates: () => App.FindDuplicates(),
  trashDuplicateApp: (path: string) => App.TrashDuplicateApp(path),

  // apps that are open while a cask changes
  runningApps: (casks: string[]) => App.RunningApps(casks),
  runningAppsForUpgradeAll: (greedy: Greedy) => App.RunningAppsForUpgradeAll(greedy),
  quitApps: (casks: string[]) => App.QuitApps(casks),
  verifyPackages: () => App.VerifyPackages(),

  // leftover files scanner
  scanLeftovers: () => App.ScanLeftovers(),
  deleteLeftovers: (paths: string[]) => App.DeleteLeftovers(paths),
  findAppFiles: (cask: string) => App.FindAppFiles(cask),
  trashAppFiles: (cask: string, paths: string[]) => App.TrashAppFiles(cask, paths),

  // Mac App Store
  masAvailable: () => App.MasAvailable(),
  masList: () => App.MasList(),
  masOutdated: () => App.MasOutdated(),
  masSearch: (term: string) => App.MasSearch(term),
  masInstall: (id: string, free: boolean) => App.MasInstall(id, free),
  masUninstall: (id: string) => App.MasUninstall(id),
  masUpgrade: (id: string) => App.MasUpgrade(id),
  masUpgradeAll: () => App.MasUpgradeAll(),

  // collections
  getCollections: () => App.GetCollections(),
  installCollection: (name: string) => App.InstallCollection(name),

  // brewfile
  exportBrewfileToFile: (without: BundleEntryType[]) => App.ExportBrewfileToFile(without),
  importBrewfile: (upgrade: boolean) => App.ImportBrewfile(upgrade),
  pickBrewfile: () => App.PickBrewfile(),
  bundleCheck: (path: string) => App.BundleCheck(path),
  bundleList: (path: string) => App.BundleList(path),
  bundleCleanupPreview: (path: string) => App.BundleCleanupPreview(path),
  bundleCleanup: (path: string) => App.BundleCleanup(path),
  brewfileInfo: () => App.BrewfileInfo(),
  setBrewfilePath: (path: string) => App.SetBrewfilePath(path),
  brewfileEntries: () => App.BrewfileEntries(),
  brewfileDiff: () => App.BrewfileDiff(),
  addToBrewfile: (name: string, tap: string, isCask: boolean) => App.AddToBrewfile(name, tap, isCask),
  removeFromBrewfile: (name: string, isCask: boolean) => App.RemoveFromBrewfile(name, isCask),
  removeEntryFromBrewfile: (kind: string, name: string) => App.RemoveEntryFromBrewfile(kind, name),
  bundleInstall: (upgrade: boolean) => App.BundleInstall(upgrade),
  brewfileVulns: () => App.BrewfileVulns(),

  // move an Intel Homebrew to Apple Silicon
  armMove: () => App.ArmMove(),
  armMoveSize: () => App.ArmMoveSize(),
  previewArmMove: () => App.PreviewArmMove(),
  startArmMove: () => App.StartArmMove(),

  // nodenv, pyenv and rbenv sync
  versionManagers: () => App.VersionManagers(),
  syncVersionManager: (id: string) => App.SyncVersionManager(id),

  // move to a new Mac
  moveExportSummary: () => App.MoveExportSummary(),
  exportMoveBundle: (without: BundleEntryType[], includeData: boolean) => App.ExportMoveBundle(without, includeData),
  pickMoveBundle: () => App.PickMoveBundle(),
  previewMoveBundle: (file: string) => App.PreviewMoveBundle(file),
  moveBundleSummary: (file: string) => App.MoveBundleSummary(file),
  mergeMoveData: (file: string) => App.MergeMoveData(file),
  importMoveBundle: (file: string, upgrade: boolean) => App.ImportMoveBundle(file, upgrade),
  finishMoveBundle: (file: string, pins: boolean, services: boolean) => App.FinishMoveBundle(file, pins, services),

  // snapshots of what is installed
  snapshots: () => App.Snapshots(),
  snapshotSettings: () => App.SnapshotSettings(),
  setSnapshotSettings: (auto: boolean, keep: number) => App.SetSnapshotSettings(auto, keep),
  saveSnapshot: () => App.SaveSnapshot(),
  deleteSnapshot: (id: string) => App.DeleteSnapshot(id),
  snapshotDiff: (id: string) => App.SnapshotDiff(id),
  previewSnapshotRestore: (id: string) => App.PreviewSnapshotRestore(id),
  restoreSnapshot: (id: string) => App.RestoreSnapshot(id),
  exportSnapshot: (id: string) => App.ExportSnapshot(id),
  revealSnapshots: () => App.RevealSnapshots(),

  gistLogs: (name: string) => App.GistLogs(name),

  // reveal / snapshot
  revealPackage: (name: string, isCask: boolean) => App.RevealPackage(name, isCask),
  revealLocalDataFile: () => App.RevealLocalDataFile(),
  localDataPath: () => App.LocalDataPath(),
  createSnapshot: () => App.CreateSnapshot(),

  // app icons / launching
  caskIcon: (name: string) => App.CaskIcon(name),
  masAppIcon: (name: string) => App.MasAppIcon(name),
  openCaskApp: (name: string) => App.OpenCaskApp(name),

  // settings
  setCaskAppDir: (dir: string) => App.SetCaskAppDir(dir),
  vulnWatch: () => App.VulnWatch(),
  setVulnWatch: (on: boolean, hours: number) => App.SetVulnWatch(on, hours),
  clearVulnAlerts: () => App.ClearVulnAlerts(),
  coolOffDays: () => App.CoolOffDays(),
  setCoolOffDays: (days: number) => App.SetCoolOffDays(days),
  clearAllData: () => App.ClearAllData(),

  // user data backup/restore
  exportUserDataToFile: () => App.ExportUserDataToFile(),
  pickUserDataFile: () => App.PickUserDataFile(),
  importUserDataFromFile: (path: string) => App.ImportUserDataFromFile(path),
  analyticsEnabled: () => App.AnalyticsEnabled(),
  analyticsSetEnabled: (enabled: boolean) => App.AnalyticsSetEnabled(enabled),

  // locale
  systemLocale: () => App.SystemLocale(),

  // self-update detection (see UpdateAvailableSignal.ts)
  updateAvailable: () => App.UpdateAvailable(),
  restartApp: () => App.RestartApp(),
}

export function pkgKey(name: string, isCask: boolean): string {
  return (isCask ? 'cask:' : 'formula:') + name
}
