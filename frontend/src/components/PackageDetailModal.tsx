import { useRunningApps } from '../lib/useRunningApps'
import type { ComponentChildren } from 'preact'
import DialogBackdrop from './DialogBackdrop'
import CodeBox from './CodeBox'
import { screenPackageSignal } from '../context/ScreenContextSignal'
import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { Trans, useTranslation } from 'react-i18next'
import { api, BrewPackage, PreInstallSecurityInfo, SecurityInfo } from '../lib/api'
import { useJobs } from '../context/JobsContext'
import { useConfirm } from '../context/ConfirmContext'
import AppFilesPanel from './AppFilesPanel'
import OlderVersionPanel from './OlderVersionPanel'
import { useUserData } from '../context/UserDataContext'
import { useCapabilities } from '../context/CapabilitiesSignal'
import {
  ArrowUpCircleIcon,
  BadgeBrokenIcon,
  BadgeInstalledIcon,
  BadgeOutdatedIcon,
  BeakerIcon,
  BrewfileIcon,
  CheckIcon,
  DownloadIcon,
  ExternalLinkIcon,
  PinIcon,
  RefreshIcon,
  ShieldIcon,
  StarIcon,
  TagIcon,
  TrashIcon,
  XIcon,
} from './Icons'
import Tabs, { TabPanel } from './Tabs'
import TryToolDialog from './TryToolDialog'
import FormulaCommandsPanel from './FormulaCommandsPanel'
import ExternalLink from './ExternalLink'
import PackageIcon from './PackageIcon'
import TypeBadge from './TypeBadge'
import DependencyGraph from './DependencyGraph'
import UntrustedTapNotice from './UntrustedTapNotice'
import DeprecationCard from './DeprecationCard'
import { useSwitchToReplacement } from '../lib/useSwitchToReplacement'
import { deriveChangelogUrl } from '../lib/changelog'
import { useUninstall } from '../lib/useUninstall'
import { untrustedTapIn } from '../lib/tapTrust'
import { untrustedRefusal } from '../lib/trust'
import { refreshSignal } from '../context/RefreshSignal'
import { brewfileEntries, isInBrewfile, loadBrewfileEntries, toggleInBrewfile } from '../context/BrewfileSignal'
import { HoldToolbar } from '../context/ToolbarSignal'
import { confirmInstall } from '../context/InstallPreviewSignal'
import { InstallSizeLine } from './InstallPreview'
import { useModalDialog } from '../lib/useModalDialog'

export interface DetailTarget {
  name: string
  isCask: boolean
}

interface Props {
  target: DetailTarget | null
  onClose: () => void
  onChanged?: () => void
}

type Tab = 'overview' | 'deps' | 'graph' | 'security'

export default function PackageDetailModal({ target, onClose, onChanged }: Props) {
  if (!target) return null
  // Keyed on the target so every open, and every switch to a different
  // package from outside, starts with fresh state. Nothing from a previous
  // package can render while the new one loads.
  return (
    <PackageDetail key={`${target.name}:${target.isCask}`} target={target} onClose={onClose} onChanged={onChanged} />
  )
}

interface DetailProps extends Props {
  target: DetailTarget
  /** Fills a window of its own rather than a dialog. */
  inWindow?: boolean
  /** Called with the package being shown, which the dependency graph can change. */
  onView?: (name: string) => void
}

export function PackageDetail({ target, onClose, onChanged, inWindow = false, onView }: DetailProps) {
  const { t } = useTranslation()
  const { runAction, notify } = useJobs()
  const confirm = useConfirm()
  // Meadow can see which package is open (context/ScreenContextSignal.ts).
  useSignalEffect(() => {
    screenPackageSignal.value = { name: target.name, isCask: target.isCask }
    return () => {
      screenPackageSignal.value = null
    }
  })
  const uninstallWithElevation = useUninstall()
  const running = useRunningApps()
  const switchToReplacement = useSwitchToReplacement()
  const userData = useUserData()
  const capabilities = useCapabilities()
  // The fetched package, tagged with the key it was fetched for. pkg and
  // loading are derived from it so a result from a previous target (the
  // modal stays mounted while closed) or a late response for a package the
  // user has since moved away from never renders against the current one.
  const loaded = useSignal<{ key: string; pkg: BrewPackage | null; error?: string } | null>(null)
  const tab = useSignal<Tab>('overview')
  const uses = useSignal<string[] | null>(null)
  const tree = useSignal<string | null>(null)
  const treeLoading = useSignal(false)
  const busy = useSignal(false)
  const tryOpen = useSignal(false)
  /** The program Try it starts with, when it was opened from the Commands list. */
  const tryCommand = useSignal('')
  const tagInput = useSignal('')
  // What's been typed and not saved yet. Until then the box shows the saved
  // note, which can load after this does or change in another window.
  const noteDraft = useSignal<string | null>(null)
  const security = useSignal<SecurityInfo | null>(null)
  const securityLoading = useSignal(false)
  const securityError = useSignal<string | null>(null)
  const preInstallSecurity = useSignal<PreInstallSecurityInfo | null>(null)
  const preInstallLoading = useSignal(false)
  const preInstallError = useSignal<string | null>(null)

  // The currently-displayed package. Starts as `target`, but clicking a
  // node in the dependency graph swaps this to view a different package's
  // detail *within the same modal* rather than stacking a second one -- see
  // the 'graph' tab below and DependencyGraph's onSelectPackage.
  const viewTarget = useSignal<DetailTarget>(target)
  const viewKey = `${viewTarget.value.name}:${viewTarget.value.isCask}`
  const loading = loaded.value?.key !== viewKey
  const pkg = !loading && loaded.value ? loaded.value.pkg : null
  const untrustedTap = !loading && !pkg ? untrustedTapIn(loaded.value?.error) : null
  const refusal = untrustedTap ? untrustedRefusal(loaded.value?.error) : null

  // Re-runs whenever viewTarget changes (a dependency graph click). Only
  // viewTarget is tracked; the resets and fetches run untracked.
  useSignalEffect(() => {
    const target = viewTarget.value
    const key = `${target.name}:${target.isCask}`
    untracked(() => {
      tab.value = 'overview'
      uses.value = null
      tree.value = null
      security.value = null
      securityError.value = null
      preInstallSecurity.value = null
      preInstallError.value = null
      noteDraft.value = null
      void loadBrewfileEntries()
      api
        .getInfo(target.name, target.isCask)
        .then((p) => (loaded.value = { key, pkg: p }))
        .catch((e) => (loaded.value = { key, pkg: null, error: String(e) }))
      if (!target.isCask) {
        api
          .uses(target.name)
          .then((v) => (uses.value = v))
          .catch(() => (uses.value = []))
      }
    })
  })

  function reload() {
    const { name, isCask } = viewTarget.peek()
    api
      .getInfo(name, isCask)
      .then((p) => (loaded.value = { key: `${name}:${isCask}`, pkg: p }))
      .catch(() => {})
  }

  function refresh() {
    reload()
    onChanged?.()
  }

  useSignalEffect(() => onView?.(viewTarget.value.name))

  // A window stays open while packages change elsewhere in mead.
  useSignalEffect(() => {
    if (inWindow && refreshSignal.value > 0) untracked(reload)
  })

  function openInWindow() {
    const { name, isCask } = viewTarget.value
    api
      .openPackageWindow(name, isCask)
      .then(onClose)
      .catch((e) => notify('error', String(e)))
  }

  async function loadTree() {
    if (tree.value !== null) return
    treeLoading.value = true
    try {
      const out = await api.deps(viewTarget.value.name, viewTarget.value.isCask)
      tree.value = out
    } catch (e) {
      tree.value = String(e)
    } finally {
      treeLoading.value = false
    }
  }

  async function loadSecurity() {
    if (security.value || securityLoading.value) return
    securityLoading.value = true
    securityError.value = null
    try {
      const info = await api.inspectCaskSecurity(viewTarget.value.name)
      security.value = info
    } catch (e) {
      securityError.value = String(e)
    } finally {
      securityLoading.value = false
    }
  }

  async function verifyBeforeInstall() {
    const { ok } = await confirm({
      title: t('packageDetail.verifyBeforeInstallConfirmTitle'),
      body: t('packageDetail.verifyBeforeInstallConfirmBody'),
      confirmLabel: t('packageDetail.verifyBeforeInstallConfirmLabel'),
    })
    if (!ok) return
    preInstallLoading.value = true
    preInstallError.value = null
    try {
      const info = await api.inspectCaskBeforeInstall(viewTarget.value.name)
      preInstallSecurity.value = info
    } catch (e) {
      preInstallError.value = String(e)
    } finally {
      preInstallLoading.value = false
    }
  }

  async function doRemoveQuarantine() {
    if (!security.value) return
    try {
      await api.removeQuarantine(viewTarget.value.name)
      security.value = null
      void loadSecurity()
    } catch (e) {
      securityError.value = String(e)
    }
  }

  async function doInstall() {
    const choice = await confirmInstall(viewTarget.value.name, viewTarget.value.isCask)
    if (!choice) return
    busy.value = true
    await runAction(() => api.installWith(viewTarget.value.name, viewTarget.value.isCask, choice.options))
    busy.value = false
    refresh()
  }

  async function doSwitch() {
    if (!pkg?.deprecation) return
    busy.value = true
    const switched = await switchToReplacement(pkg, pkg.deprecation)
    busy.value = false
    if (switched) refresh()
  }

  async function doUpgrade() {
    const { name, isCask } = viewTarget.value
    busy.value = true
    if (!isCask || (await running.beforeUpgrade([name], name))) await runAction(() => api.upgrade(name, isCask))
    busy.value = false
    refresh()
  }

  async function doUninstall() {
    if (!pkg) return
    const checkboxes: { label: string }[] = []
    const zapIdx = viewTarget.value.isCask
      ? checkboxes.push({ label: t('packageDetail.checkboxRemoveAppData') }) - 1
      : -1
    const forceIdx = checkboxes.push({ label: t('packageDetail.checkboxRemoveAllVersions') }) - 1
    const snapshotIdx = capabilities.hasTimeMachine
      ? checkboxes.push({ label: t('packageDetail.checkboxSnapshot') }) - 1
      : -1

    const zapTrashPaths = pkg.zapTrashPaths ?? []
    const body =
      viewTarget.value.isCask && zapTrashPaths.length > 0
        ? t('packageDetail.confirmUninstallBodyWithZap', { paths: zapTrashPaths.join('\n') })
        : t('packageDetail.confirmUninstallBody')

    const openApps = viewTarget.value.isCask ? await running.open([viewTarget.value.name]) : []
    const answer = await confirm({
      title: t('packageDetail.confirmUninstallTitle', { name: viewTarget.value.name }),
      body: openApps.length > 0 ? `${body}\n\n${running.note}` : body,
      confirmLabel: t('common.uninstall'),
      danger: true,
      checkboxes,
      apps: openApps,
    })
    const { checked } = answer
    if (!(await running.settle(openApps, answer))) return
    const zap = zapIdx >= 0 && checked[zapIdx]
    const force = checked[forceIdx]
    const snapshot = snapshotIdx >= 0 && checked[snapshotIdx]

    busy.value = true
    if (snapshot) {
      try {
        await api.createSnapshot()
        notify('success', t('packageDetail.localSnapshotCreated'))
      } catch (e) {
        notify('error', String(e))
      }
    }
    await uninstallWithElevation(
      { name: viewTarget.value.name, isCask: viewTarget.value.isCask, zap, force },
      {
        title: t('packageDetail.elevateUninstallTitle'),
        body: t('packageDetail.elevateUninstallBody'),
        confirmLabel: t('packageDetail.elevateUninstallConfirmLabel'),
      }
    )
    busy.value = false
    refresh()
  }

  async function doReinstall() {
    const choice = await confirmInstall(viewTarget.value.name, viewTarget.value.isCask, 'reinstall')
    if (!choice) return
    busy.value = true
    await runAction(() => api.reinstallWith(viewTarget.value.name, viewTarget.value.isCask, choice.options))
    busy.value = false
    refresh()
  }

  async function doPinToggle() {
    if (!pkg) return
    busy.value = true
    await runAction(() =>
      pkg.pinned ? api.unpin(viewTarget.value.name, pkg.isCask) : api.pin(viewTarget.value.name, pkg.isCask)
    )
    busy.value = false
    refresh()
  }

  async function doKeepToggle() {
    if (!pkg) return
    const { name } = viewTarget.value
    const keep = !pkg.installedOnRequest
    busy.value = true
    try {
      if (!keep) {
        const users = uses.value ?? (await api.uses(name))
        const { ok } = await confirm({
          title: t('packageDetail.unkeepTitle', { name }),
          body:
            users.length > 0
              ? t('packageDetail.unkeepUsed', { name, users: users.join(', ') })
              : t('packageDetail.unkeepUnused', { name }),
          confirmLabel: t('packageDetail.unkeep'),
          danger: users.length === 0,
        })
        if (!ok) return
      }
      await runAction(() => api.setKeep(name, keep))
      refresh()
    } catch (e) {
      notify('error', String(e))
    } finally {
      busy.value = false
    }
  }

  async function doLinkToggle() {
    if (!pkg) return
    const { name } = viewTarget.value
    if (!pkg.linked && pkg.kegOnlyByMacos) {
      notify('error', t('packageDetail.linkRefused', { name }))
      return
    }
    busy.value = true
    try {
      if (pkg.linked) {
        await runAction(() => api.unlink(name))
      } else {
        const replaced = await api.linkPreview(name)
        const body = [
          pkg.kegOnly && t('packageDetail.linkKegOnly', { name }),
          replaced.length > 0 && [t('packageDetail.linkReplaces'), ...replaced].join('\n'),
        ].filter(Boolean)
        if (body.length > 0) {
          const { ok } = await confirm({
            title: t('packageDetail.linkTitle', { name }),
            body: body.join('\n\n'),
            confirmLabel: t('common.link'),
            danger: replaced.length > 0,
          })
          if (!ok) return
        }
        await runAction(() => api.link(name, replaced.length > 0, pkg.kegOnly))
      }
      refresh()
    } catch (e) {
      notify('error', String(e))
    } finally {
      busy.value = false
    }
  }

  async function doReveal() {
    try {
      await api.revealPackage(viewTarget.value.name, viewTarget.value.isCask)
    } catch (e) {
      notify('error', String(e))
    }
  }

  const tags = userData.tagsFor(viewTarget.value.name, viewTarget.value.isCask)
  const favorite = userData.isFavorite(viewTarget.value.name, viewTarget.value.isCask)
  const inBrewfile = isInBrewfile(brewfileEntries.value, viewTarget.value.name, viewTarget.value.isCask, pkg?.tap ?? '')
  const brewfileLabel = inBrewfile ? t('keptBrewfile.removeFromBrewfile') : t('keptBrewfile.addToBrewfile')

  async function toggleBrewfile() {
    const target = viewTarget.value
    try {
      await toggleInBrewfile(target.name, pkg?.tap ?? '', target.isCask)
      notify('success', t(inBrewfile ? 'keptBrewfile.removedToast' : 'keptBrewfile.addedToast', { name: target.name }))
    } catch (e) {
      notify('error', String(e))
    }
  }

  function addTag() {
    const t = tagInput.value.trim()
    if (!t) return
    if (!tags.includes(t)) {
      void userData.setTags(viewTarget.value.name, viewTarget.value.isCask, [...tags, t])
    }
    tagInput.value = ''
  }

  function removeTag(t: string) {
    void userData.setTags(
      viewTarget.value.name,
      viewTarget.value.isCask,
      tags.filter((x) => x !== t)
    )
  }

  async function saveNote() {
    const draft = noteDraft.value
    if (draft === null) return
    await userData.setNote(viewTarget.value.name, viewTarget.value.isCask, draft)
    if (noteDraft.value === draft) noteDraft.value = null
  }

  const changelogLink = pkg ? deriveChangelogUrl(pkg) : null

  return (
    <Frame inWindow={inWindow} wide={tab.value === 'graph'} onClose={onClose}>
      {!inWindow && (
        <div className="absolute right-3 top-3 flex gap-1">
          {capabilities.hasSeparateWindows && (
            <button
              type="button"
              className="btn btn-sm btn-circle btn-ghost"
              onClick={openInWindow}
              title={t('menu.openInNewWindow')}
              aria-label={t('menu.openInNewWindow')}
            >
              <ExternalLinkIcon className="size-4" />
            </button>
          )}
          <button
            data-guide="detail-close"
            type="button"
            className="btn btn-sm btn-circle btn-ghost"
            onClick={onClose}
            aria-label={t('packageDetail.closeAriaLabel')}
          >
            <XIcon className="size-4" />
          </button>
        </div>
      )}

      {loading && (
        <div className="flex items-center gap-2 text-base-content/60 py-8 justify-center">
          <span className="loading loading-spinner loading-sm" /> {t('packageDetail.loading')}
        </div>
      )}

      {!loading && !pkg && (
        <div className="py-8 text-center text-base-content/60">
          {t('packageDetail.notLoaded')}
          {untrustedTap && (
            <div className="mt-4">
              <UntrustedTapNotice taps={[untrustedTap]} refusal={refusal} onTrusted={refresh} />
            </div>
          )}
        </div>
      )}

      {!loading && pkg && (
        <>
          <div className={`flex items-start gap-3 ${inWindow ? '' : 'pr-18'}`}>
            <PackageIcon
              name={viewTarget.value.name}
              isCask={viewTarget.value.isCask}
              className="size-12 mt-0.5 rounded-xl ring-1 ring-primary/40 shadow-card"
            />
            <button
              type="button"
              className="btn btn-sm btn-circle btn-ghost mt-0.5"
              onClick={() => userData.toggleFavorite(viewTarget.value.name, viewTarget.value.isCask)}
              aria-label={t('packageDetail.toggleFavoriteAriaLabel')}
            >
              <StarIcon filled={favorite} className={`size-4 ${favorite ? 'text-warning' : ''}`} />
            </button>
            {pkg.installed && (
              <button
                type="button"
                className="btn btn-sm btn-circle btn-ghost mt-0.5"
                onClick={() => void toggleBrewfile()}
                title={brewfileLabel}
                aria-label={brewfileLabel}
              >
                <BrewfileIcon filled={inBrewfile} className={`size-4 ${inBrewfile ? 'text-primary' : ''}`} />
              </button>
            )}
            <div className="min-w-0">
              <h3 id="package-detail-title" className="font-bold text-lg break-words [overflow-wrap:anywhere]">
                {pkg.fullName || pkg.name}
              </h3>
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                <TypeBadge isCask={pkg.isCask} />
                {pkg.installed && (
                  <span className="badge badge-sm badge-success badge-outline gap-1">
                    <BadgeInstalledIcon className="size-3" />
                    {t('common.badgeInstalled')}
                  </span>
                )}
                {pkg.outdated && (
                  <span className="badge badge-sm badge-warning badge-outline gap-1">
                    <BadgeOutdatedIcon className="size-3" />
                    {t('common.badgeOutdated')}
                  </span>
                )}
                {pkg.pinned && <span className="badge badge-sm badge-outline">{t('common.badgePinned')}</span>}
                {!pkg.isCask && pkg.installed && !pkg.linked && (
                  <span className="badge badge-sm badge-warning badge-outline">{t('common.badgeUnlinked')}</span>
                )}
                {pkg.deprecated && (
                  <span className="badge badge-sm badge-error badge-outline gap-1">
                    <BadgeBrokenIcon className="size-3" />
                    {t('common.badgeDeprecated')}
                  </span>
                )}
                {pkg.disabled && (
                  <span className="badge badge-sm badge-error gap-1">
                    <BadgeBrokenIcon className="size-3" />
                    {t('common.badgeDisabled')}
                  </span>
                )}
                {pkg.kegOnly && <span className="badge badge-sm badge-ghost">{t('common.badgeKegOnly')}</span>}
                {pkg.isCask && pkg.autoUpdates && (
                  <span className="badge badge-sm badge-ghost">{t('common.badgeAutoUpdates')}</span>
                )}
                {tags.map((tag) => (
                  <span key={tag} className="badge badge-sm badge-neutral gap-1">
                    {tag}
                    <button
                      type="button"
                      onClick={() => removeTag(tag)}
                      aria-label={t('packageDetail.removeTagAriaLabel', { tag })}
                    >
                      <XIcon className="size-2.5" />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          </div>

          {pkg.desc && <p className="text-sm text-base-content/80 mt-3">{pkg.desc}</p>}

          {!pkg.installed && (
            <InstallSizeLine
              key={`${viewTarget.value.isCask}:${viewTarget.value.name}`}
              name={viewTarget.value.name}
              isCask={viewTarget.value.isCask}
            />
          )}

          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-base-content/60 mt-2">
            {pkg.version && (
              <span>
                {t('packageDetail.latestLabel')} <span className="font-mono">{pkg.version}</span>
              </span>
            )}
            {pkg.installedVersion && (
              <span>
                {t('packageDetail.installedLabel')} <span className="font-mono">{pkg.installedVersion}</span>
              </span>
            )}
            {pkg.license && <span>{t('packageDetail.license', { license: pkg.license })}</span>}
            {pkg.tap && <span>{t('packageDetail.tap', { tap: pkg.tap })}</span>}
            {changelogLink && (
              <ExternalLink className="link inline-flex items-center gap-1" href={changelogLink.url}>
                {t(changelogLink.kind === 'releases' ? 'packageDetail.releaseNotes' : 'packageDetail.homepage')}{' '}
                <ExternalLinkIcon className="size-3" />
              </ExternalLink>
            )}
            {pkg.installed && (
              <button type="button" className="link inline-flex items-center gap-1 cursor-pointer" onClick={doReveal}>
                {capabilities.hasFinder ? t('packageDetail.revealInFinder') : t('common.openFolder')}
              </button>
            )}
          </div>

          <label className="input input-sm w-full mt-2">
            <TagIcon className="size-3.5 opacity-50" />
            <input
              type="text"
              aria-label={t('packageDetail.tagPlaceholder')}
              placeholder={t('packageDetail.tagPlaceholder')}
              value={tagInput.value}
              onInput={(e) => (tagInput.value = e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  addTag()
                }
              }}
            />
          </label>

          <Tabs
            idBase="detail"
            guide="detail-tabs"
            value={tab.value}
            onChange={(id) => {
              tab.value = id
              if (id === 'deps') void loadTree()
              if (id === 'security' && pkg.installed) void loadSecurity()
            }}
            items={[
              { id: 'overview', label: t('packageDetail.tabOverview') },
              { id: 'deps', label: t('packageDetail.tabDependencies') },
              { id: 'graph', label: t('packageDetail.tabDependencyGraph') },
              ...(pkg.isCask && capabilities.hasGatekeeper
                ? [{ id: 'security' as const, label: t('packageDetail.tabSecurity') }]
                : []),
            ]}
            className="tabs tabs-border mt-4"
          />

          <TabPanel idBase="detail" value={tab.value}>
            {tab.value === 'overview' && (
              <div className="mt-3 space-y-3 text-sm">
                {pkg.deprecation && (
                  <DeprecationCard
                    deprecation={pkg.deprecation}
                    installed={pkg.installed}
                    busy={busy.value}
                    onOpenReplacement={() =>
                      pkg.deprecation &&
                      (viewTarget.value = {
                        name: pkg.deprecation.replacement,
                        isCask: pkg.deprecation.replacementIsCask,
                      })
                    }
                    onSwitch={() => void doSwitch()}
                  />
                )}
                {pkg.caveats && (
                  <div role="status" className="alert alert-warning alert-soft text-xs whitespace-pre-wrap">
                    {pkg.caveats}
                  </div>
                )}
                {!pkg.isCask && pkg.installed && (
                  <FormulaCommandsPanel
                    key={pkg.name}
                    name={pkg.name}
                    onTry={(command) => {
                      tryCommand.value = command
                      tryOpen.value = true
                    }}
                  />
                )}
                {pkg.isCask && !pkg.installed && (pkg.artifacts?.length ?? 0) > 0 && (
                  <div>
                    <div className="font-medium text-xs uppercase text-base-content/50 mb-1">
                      {t('packageDetail.whatThisInstalls')}
                    </div>
                    <ul className="text-xs text-base-content/70 list-disc list-inside">
                      {pkg.artifacts.map((a) => (
                        <li key={a}>{a}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {pkg.isCask && capabilities.hasGatekeeper && <AppFilesPanel key={pkg.name} cask={pkg.name} />}
                {!pkg.isCask && !pkg.name.includes('@') && (
                  <OlderVersionPanel key={pkg.name} name={pkg.name} current={pkg.version} />
                )}
                {(pkg.otherVersions?.length ?? 0) > 0 && (
                  <div>
                    <div className="font-medium text-xs uppercase text-base-content/50 mb-1">
                      {t('packageDetail.otherVersions')}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {pkg.otherVersions.map((name) => (
                        <button
                          type="button"
                          key={name}
                          className="btn btn-xs"
                          onClick={() => (viewTarget.value = { name, isCask: false })}
                        >
                          {name}
                        </button>
                      ))}
                    </div>
                    <p className="text-base-content/50 text-xs mt-1">{t('packageDetail.otherVersionsHint')}</p>
                  </div>
                )}
                {!pkg.isCask && (
                  <div>
                    <div className="font-medium text-xs uppercase text-base-content/50 mb-1">
                      {t('packageDetail.usedBy')}
                    </div>
                    {uses.value === null ? (
                      <span className="text-base-content/50 text-xs">{t('common.loading')}</span>
                    ) : uses.value.length === 0 ? (
                      <span className="text-base-content/50 text-xs">{t('packageDetail.usedByNone')}</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {uses.value.map((u) => (
                          <span key={u} className="badge badge-ghost badge-sm">
                            {u}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                {(pkg.dependencies?.length ?? 0) > 0 && (
                  <div>
                    <div className="font-medium text-xs uppercase text-base-content/50 mb-1">
                      {t('packageDetail.dependsOn')}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {pkg.dependencies.map((d) => (
                        <span key={d} className="badge badge-ghost badge-sm">
                          {d}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {(pkg.conflictsWith?.length ?? 0) > 0 && (
                  <div>
                    <div className="font-medium text-xs uppercase text-base-content/50 mb-1">
                      {t('packageDetail.conflictsWith')}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {pkg.conflictsWith.map((d) => (
                        <span key={d} className="badge badge-error badge-outline badge-sm">
                          {d}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                <div>
                  <div className="font-medium text-xs uppercase text-base-content/50 mb-1">
                    {t('packageDetail.noteLabel')}
                  </div>
                  <textarea
                    aria-label={t('packageDetail.noteLabel')}
                    className="textarea textarea-sm w-full"
                    rows={2}
                    placeholder={t('packageDetail.notePlaceholder')}
                    value={noteDraft.value ?? userData.noteFor(viewTarget.value.name, viewTarget.value.isCask)}
                    onInput={(e) => (noteDraft.value = e.currentTarget.value)}
                    onBlur={() => void saveNote()}
                  />
                </div>
              </div>
            )}

            {tab.value === 'deps' && (
              <div className="mt-3">
                {treeLoading.value ? (
                  <div className="flex items-center gap-2 text-base-content/60 text-sm py-4">
                    <span className="loading loading-spinner loading-xs" /> {t('packageDetail.loadingDepTree')}
                  </div>
                ) : (
                  <CodeBox label={t('codeBox.dependencyTree')} className="max-h-72">
                    {tree.value || t('packageDetail.noDependencies')}
                  </CodeBox>
                )}
              </div>
            )}

            {tab.value === 'graph' && (
              <DependencyGraph
                key={viewKey}
                target={viewTarget.value}
                onSelectPackage={(t) => (viewTarget.value = t)}
              />
            )}

            {tab.value === 'security' && pkg.installed && (
              <div className="mt-3 text-sm">
                {securityLoading.value && (
                  <div className="flex items-center gap-2 text-base-content/60 py-4">
                    <span className="loading loading-spinner loading-xs" /> {t('packageDetail.inspectingSignature')}
                  </div>
                )}
                {securityError.value && (
                  <div role="alert" className="alert alert-error alert-soft text-xs">
                    {securityError.value}
                  </div>
                )}
                {security.value && !securityLoading.value && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      {security.value.gatekeeperOk ? (
                        <CheckIcon className="size-4 text-success" />
                      ) : (
                        <ShieldIcon className="size-4 text-error" />
                      )}
                      <span>
                        {security.value.gatekeeperOk
                          ? t('packageDetail.gatekeeperPass')
                          : t('packageDetail.gatekeeperFail')}
                      </span>
                    </div>
                    <div className="text-xs text-base-content/60 space-y-1">
                      <div>
                        {t('packageDetail.signed', {
                          value: security.value.signed ? t('packageDetail.yes') : t('packageDetail.no'),
                        })}
                      </div>
                      {security.value.authority && (
                        <div>{t('packageDetail.authority', { authority: security.value.authority })}</div>
                      )}
                      {security.value.teamId && (
                        <div>{t('packageDetail.teamId', { teamId: security.value.teamId })}</div>
                      )}
                      <div>
                        {t('packageDetail.quarantineFlag', {
                          value: security.value.quarantined
                            ? t('packageDetail.quarantinePresent')
                            : t('packageDetail.quarantineCleared'),
                        })}
                      </div>
                    </div>
                    {security.value.quarantined && (
                      <button type="button" className="btn btn-xs" onClick={doRemoveQuarantine}>
                        {t('packageDetail.removeQuarantine')}
                      </button>
                    )}
                    <CodeBox label={t('codeBox.assessment')} className="max-h-40 mt-2">
                      {security.value.assessment}
                    </CodeBox>
                  </div>
                )}
              </div>
            )}

            {tab.value === 'security' && !pkg.installed && (
              <div className="mt-3 text-sm space-y-3">
                <p className="text-xs text-base-content/60">
                  <Trans
                    i18nKey="packageDetail.verifyBeforeInstallExplainer"
                    components={{ path: <span className="font-mono" /> } as any}
                  />
                </p>
                {!preInstallSecurity.value && !preInstallLoading.value && (
                  <button type="button" className="btn btn-sm" onClick={verifyBeforeInstall}>
                    <ShieldIcon className="size-4" /> {t('packageDetail.verifyBeforeInstallButton')}
                  </button>
                )}
                {preInstallLoading.value && (
                  <div className="flex items-center gap-2 text-base-content/60 py-4">
                    <span className="loading loading-spinner loading-xs" /> {t('packageDetail.verifyingBeforeInstall')}
                  </div>
                )}
                {preInstallError.value && (
                  <div role="alert" className="alert alert-error alert-soft text-xs">
                    {preInstallError.value}
                  </div>
                )}
                {preInstallSecurity.value && !preInstallLoading.value && (
                  <div className="space-y-2">
                    {!preInstallSecurity.value.unsupported && (
                      <div className="flex items-center gap-2">
                        {preInstallSecurity.value.gatekeeperOk ? (
                          <CheckIcon className="size-4 text-success" />
                        ) : (
                          <ShieldIcon className="size-4 text-error" />
                        )}
                        <span>
                          {preInstallSecurity.value.gatekeeperOk
                            ? t('packageDetail.gatekeeperPass')
                            : t('packageDetail.gatekeeperFail')}
                        </span>
                      </div>
                    )}
                    <div className="text-xs text-base-content/60 space-y-1">
                      {preInstallSecurity.value.downloadSizeHuman && (
                        <div>
                          {t('packageDetail.downloadSize', { size: preInstallSecurity.value.downloadSizeHuman })}
                        </div>
                      )}
                      {!preInstallSecurity.value.unsupported && (
                        <>
                          <div>
                            {t('packageDetail.signed', {
                              value: preInstallSecurity.value.signed ? t('packageDetail.yes') : t('packageDetail.no'),
                            })}
                          </div>
                          {preInstallSecurity.value.authority && (
                            <div>{t('packageDetail.authority', { authority: preInstallSecurity.value.authority })}</div>
                          )}
                          {preInstallSecurity.value.teamId && (
                            <div>{t('packageDetail.teamId', { teamId: preInstallSecurity.value.teamId })}</div>
                          )}
                          <div>
                            {t('packageDetail.notarized', {
                              value: preInstallSecurity.value.notarized
                                ? t('packageDetail.yes')
                                : t('packageDetail.no'),
                            })}
                          </div>
                        </>
                      )}
                    </div>
                    {preInstallSecurity.value.note && (
                      <div role="status" className="alert alert-warning alert-soft text-xs">
                        {preInstallSecurity.value.note}
                      </div>
                    )}
                    {preInstallSecurity.value.assessment && (
                      <CodeBox label={t('codeBox.assessment')} className="max-h-40 mt-2">
                        {preInstallSecurity.value.assessment}
                      </CodeBox>
                    )}
                    <button type="button" className="btn btn-xs" onClick={verifyBeforeInstall}>
                      {t('packageDetail.verifyBeforeInstallAgain')}
                    </button>
                  </div>
                )}
              </div>
            )}
          </TabPanel>

          <div className="modal-action flex-wrap">
            {!pkg.isCask && !(pkg.disabled && !pkg.installed) && (
              <button
                type="button"
                className="btn"
                disabled={busy.value}
                title={t('tryTool.tryItTitle', { name: pkg.name })}
                onClick={() => {
                  tryCommand.value = ''
                  tryOpen.value = true
                }}
              >
                <BeakerIcon className="size-4" /> {t('tryTool.tryIt')}
              </button>
            )}
            {!pkg.isCask && pkg.installed && (
              <button
                data-guide="detail-link"
                type="button"
                className="btn"
                disabled={busy.value}
                onClick={doLinkToggle}
              >
                <RefreshIcon className="size-4" /> {pkg.linked ? t('common.unlink') : t('common.link')}
              </button>
            )}
            {!pkg.isCask && pkg.installed && (
              <button
                data-guide="detail-keep"
                type="button"
                className="btn"
                disabled={busy.value}
                onClick={doKeepToggle}
              >
                {pkg.installedOnRequest ? t('packageDetail.unkeep') : t('packageDetail.keep')}
              </button>
            )}
            {pkg.installed && (
              <button
                data-guide="detail-pin"
                type="button"
                className="btn"
                disabled={busy.value}
                onClick={doPinToggle}
                title={pkg.isCask && pkg.autoUpdates ? t('packageDetail.pinCaskNote') : undefined}
              >
                <PinIcon className="size-4" /> {pkg.pinned ? t('common.unpin') : t('common.pin')}
              </button>
            )}
            {pkg.installed && pkg.outdated && (
              <button
                data-guide="detail-upgrade"
                type="button"
                className="btn btn-warning"
                disabled={busy.value}
                onClick={doUpgrade}
              >
                <ArrowUpCircleIcon className="size-4" /> {t('common.upgrade')}
              </button>
            )}
            {pkg.installed && (
              <button
                data-guide="detail-reinstall"
                type="button"
                className="btn"
                disabled={busy.value}
                onClick={doReinstall}
              >
                <RefreshIcon className="size-4" /> {t('common.reinstall')}
              </button>
            )}
            {pkg.installed ? (
              <button
                data-guide="detail-uninstall"
                type="button"
                className="btn btn-error"
                disabled={busy.value}
                onClick={doUninstall}
              >
                <TrashIcon className="size-4" /> {t('common.uninstall')}
              </button>
            ) : (
              <button
                data-guide="detail-install"
                type="button"
                className="btn btn-primary"
                disabled={busy.value}
                onClick={doInstall}
              >
                <DownloadIcon className="size-4" /> {t('common.install')}
              </button>
            )}
          </div>
        </>
      )}
      {tryOpen.value && pkg && !pkg.isCask && (
        <TryToolDialog
          key={pkg.name}
          name={pkg.name}
          installed={pkg.installed}
          command={tryCommand.value}
          onClose={() => {
            tryOpen.value = false
            refresh()
          }}
        />
      )}
    </Frame>
  )
}

interface FrameProps {
  inWindow: boolean
  wide: boolean
  onClose: () => void
  children: ComponentChildren
}

/** What goes round the details: a dialog over the page, or nothing in a window. */
function Frame({ inWindow, wide, onClose, children }: FrameProps) {
  if (inWindow) return <div className="p-6">{children}</div>
  return (
    <DialogFrame wide={wide} onClose={onClose}>
      {children}
    </DialogFrame>
  )
}

function DialogFrame({ wide, onClose, children }: Omit<FrameProps, 'inWindow'>) {
  const { t } = useTranslation()
  const { ref: dialogRef, onCancel } = useModalDialog(onClose)
  return (
    <dialog
      className="modal"
      ref={dialogRef}
      onCancel={onCancel}
      aria-labelledby="package-detail-title"
      aria-label={t('packageDetail.dialogLabel')}
    >
      <HoldToolbar />
      <div className={`modal-box ${wide ? 'max-w-4xl' : 'max-w-2xl'}`}>{children}</div>
      <DialogBackdrop onClose={onClose} />
    </dialog>
  )
}
