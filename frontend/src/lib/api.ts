import * as App from '../../wailsjs/go/app/App'
import { brew, menubar, platform, security, store, touchid } from '../../wailsjs/go/models'

export type BrewPackage = brew.BrewPackage
export type CacheInfo = brew.CacheInfo
export type OutdatedPackage = brew.OutdatedPackage
export type SearchResult = brew.SearchResult
export type Service = brew.Service
export type SystemInfo = brew.SystemInfo
export type UserData = store.UserData
export type HistoryEntry = store.HistoryEntry
export type VulnResult = security.VulnResult
export type Vulnerability = security.Vulnerability
export type VulnSeverity = 'critical' | 'high' | 'medium' | 'low' | 'unknown'
export type SecurityInfo = security.SecurityInfo
export type AdoptCandidate = brew.AdoptCandidate
export type DuplicateApp = brew.DuplicateApp
export type MasApp = brew.MasApp
export type Collection = brew.Collection
export type Tap = brew.Tap
export type BundleCleanupItem = brew.BundleCleanupItem
export type BundleEntryType =
  'formula' | 'cask' | 'tap' | 'mas' | 'vscode' | 'go' | 'cargo' | 'uv' | 'flatpak' | 'winget' | 'krew' | 'npm'
export type PackageSize = brew.PackageSize
export type TouchIDStatus = touchid.Status
export type MenuBarStatus = menubar.Status
export type Capabilities = platform.Capabilities
export type DependencyGraph = brew.DependencyGraph
export type DependencyNode = brew.DependencyNode
export type DependencyEdge = brew.DependencyEdge
export type LeftoverItem = security.LeftoverItem
export type LeftoverKind = 'applicationSupport' | 'caches' | 'preferences' | 'logs' | 'savedState'
export type PreInstallSecurityInfo = security.PreInstallSecurityInfo
export type ContainerKind = 'dmg' | 'pkg' | 'zip' | 'unknown'

export const api = {
  getSystemInfo: () => App.GetSystemInfo(),
  capabilities: () => App.Capabilities(),
  listInstalled: () => App.ListInstalled(),
  getInfo: (name: string, isCask: boolean) => App.GetInfo(name, isCask),
  search: (query: string, desc = false) => App.Search(query, desc),
  providers: (command: string) => App.Providers(command),
  outdated: (greedy = false) => App.Outdated(greedy),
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
  config: () => App.Config(),

  install: (name: string, isCask: boolean) => App.Install(name, isCask),
  uninstall: (name: string, isCask: boolean, zap = false, force = false) => App.Uninstall(name, isCask, zap, force),
  uninstallElevated: (name: string, isCask: boolean, zap = false, force = false) =>
    App.UninstallElevated(name, isCask, zap, force),
  reinstall: (name: string, isCask: boolean) => App.Reinstall(name, isCask),
  upgrade: (name: string, isCask: boolean) => App.Upgrade(name, isCask),
  upgradeFormulae: (names: string[]) => App.UpgradeFormulae(names),
  upgradeAll: (greedy = false) => App.UpgradeAll(greedy),
  previewUpgradeAll: (greedy: boolean) => App.PreviewUpgradeAll(greedy),
  cancelUpgradePreview: () => App.CancelUpgradePreview(),
  update: () => App.Update(),
  updateQuiet: () => App.UpdateQuiet(),
  cleanup: (dryRun: boolean) => App.Cleanup(dryRun),
  clearCache: () => App.ClearCache(),
  doctor: () => App.Doctor(),
  repairTaps: () => App.RepairTaps(),
  runSetup: (name: string) => App.RunSetup(name),
  resetTargets: () => App.ResetTargets(),
  resetHomebrew: (names: string[], discard: boolean) => App.ResetHomebrew(names, discard),
  pin: (name: string) => App.Pin(name),
  unpin: (name: string) => App.Unpin(name),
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
  tapRemoveForce: (name: string) => App.TapRemoveForce(name),
  serviceStart: (name: string) => App.ServiceStart(name),
  serviceRun: (name: string) => App.ServiceRun(name),
  serviceLog: (name: string, errorLog: boolean) => App.ServiceLog(name, errorLog),
  revealServiceLog: (name: string, errorLog: boolean) => App.RevealServiceLog(name, errorLog),
  serviceStop: (name: string) => App.ServiceStop(name),
  serviceRestart: (name: string) => App.ServiceRestart(name),
  servicesCleanup: () => App.ServicesCleanup(),
  cancelJob: (id: string) => App.CancelJob(id),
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
  findDuplicateApps: () => App.FindDuplicateApps(),

  // leftover files scanner
  scanLeftovers: () => App.ScanLeftovers(),
  deleteLeftovers: (paths: string[]) => App.DeleteLeftovers(paths),

  // Mac App Store
  masAvailable: () => App.MasAvailable(),
  masList: () => App.MasList(),
  masOutdated: () => App.MasOutdated(),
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
  clearAllData: () => App.ClearAllData(),

  // user data backup/restore
  exportUserDataToFile: () => App.ExportUserDataToFile(),
  pickUserDataFile: () => App.PickUserDataFile(),
  importUserDataFromFile: (path: string) => App.ImportUserDataFromFile(path),
  analyticsState: () => App.AnalyticsState(),
  analyticsSetEnabled: (enabled: boolean) => App.AnalyticsSetEnabled(enabled),
  analyticsRegenerateUUID: () => App.AnalyticsRegenerateUUID(),

  // locale
  systemLocale: () => App.SystemLocale(),

  // self-update detection (see UpdateAvailableSignal.ts)
  updateAvailable: () => App.UpdateAvailable(),
  restartApp: () => App.RestartApp(),
}

export function pkgKey(name: string, isCask: boolean): string {
  return (isCask ? 'cask:' : 'formula:') + name
}
