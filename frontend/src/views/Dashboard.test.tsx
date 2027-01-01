// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, opts?: { count?: number }) => (opts ? `${key}:${opts.count}` : key) }),
}))

const { api, bump, snoozed, confirm } = vi.hoisted(() => ({
  api: {
    getUserData: vi.fn(),
    cacheInfo: vi.fn(),
    checkCasks: vi.fn(),
    services: vi.fn(),
    upgrade: vi.fn(),
    upgradeAll: vi.fn(),
    doctor: vi.fn(),
    scanVulnerabilities: vi.fn(),
    setupCheck: vi.fn(),
    findDuplicates: vi.fn(),
    runningApps: vi.fn(),
    runningAppsForUpgradeAll: vi.fn(),
    quitApps: vi.fn(),
  },
  confirm: vi.fn(),
  bump: vi.fn(),
  snoozed: new Set<string>(),
}))
vi.mock('../lib/api', () => ({ api }))
vi.mock('../context/ConfirmContext', () => ({ useConfirm: () => confirm }))
vi.mock('../components/PackageIcon', () => ({ default: () => null }))
vi.mock('../components/PackageDetailModal', () => ({
  default: ({ target }: { target: { name: string } | null }) =>
    target ? <div role="dialog">{target.name}</div> : null,
}))
vi.mock('../context/JobsContext', () => ({
  useJobs: () => ({ runAction: async (action: () => Promise<string>) => void (await action()) }),
}))
vi.mock('../context/UserDataContext', () => ({
  snoozedUntil: (name: string) => (snoozed.has(name) ? new Date() : null),
}))
vi.mock('../context/OutdatedSignal', async () => {
  const { signal } = await import('@preact/signals')
  return { outdatedSignal: signal({ items: null, loading: true, error: null }) }
})
vi.mock('../context/SystemInfoSignal', async () => {
  const { signal } = await import('@preact/signals')
  const systemInfoSignal = signal({})
  return { systemInfoSignal, useSystemInfo: () => ({ ...systemInfoSignal.value, refresh: vi.fn() }) }
})
vi.mock('../context/RefreshSignal', async () => {
  const { signal, untracked, useSignalEffect } = await import('@preact/signals')
  const refreshSignal = signal(0)
  bump.mockImplementation(() => void refreshSignal.value++)
  const useRefreshEffect = (fn: () => void) =>
    useSignalEffect(() => {
      void refreshSignal.value
      untracked(fn)
    })
  return { bump: () => bump(), refreshSignal, useRefreshEffect }
})

import { refreshSignal } from '../context/RefreshSignal'
import { outdatedSignal } from '../context/OutdatedSignal'
import { servicesSignal } from '../context/ServicesSignal'
import { systemInfoSignal } from '../context/SystemInfoSignal'
import { setupChecklistOpenSignal } from '../context/SetupSignal'
import { initialVulnScanState, vulnScanSignal } from '../context/VulnScanSignal'
import type { OutdatedPackage } from '../lib/api'
import { openRepairTabSignal } from '../context/RepairSignal'
import { duplicatesSignal, openDuplicatesTabSignal } from '../context/DuplicatesSignal'
import Dashboard from './Dashboard'

const pkg = (name: string, over = {}) =>
  ({
    name,
    isCask: false,
    installedVersions: ['1.0'],
    currentVersion: '2.0',
    pinned: false,
    ...over,
  }) as OutdatedPackage

const info = { installedFormulaCount: 4, installedCaskCount: 2, deprecatedCount: 1, disabledCount: 0, pinnedCount: 0 }
const props = { onNavigate: vi.fn(), onNavigateInstalled: vi.fn(), onSearch: vi.fn() }

const show = (items: OutdatedPackage[] | null, error: string | null = null) => {
  outdatedSignal.value = { items, loading: !items && !error, error }
  return render(<Dashboard {...props} />)
}

beforeEach(() => {
  vi.clearAllMocks()
  bump.mockImplementation(() => void refreshSignal.value++)
  snoozed.clear()
  vulnScanSignal.value = initialVulnScanState
  systemInfoSignal.value = { info, loading: false, error: null } as never
  api.getUserData.mockResolvedValue({ history: [] })
  api.cacheInfo.mockResolvedValue({ sizeHuman: '1.2 GB' })
  api.checkCasks.mockResolvedValue({ checked: 3, issues: [] })
  api.findDuplicates.mockResolvedValue([])
  api.runningApps.mockResolvedValue([])
  api.runningAppsForUpgradeAll.mockResolvedValue([])
  api.quitApps.mockResolvedValue({ asked: [], stillOpen: [] })
  confirm.mockResolvedValue({ ok: true, checked: [] })
  duplicatesSignal.value = { groups: null, scanning: false, error: null }
  api.services.mockResolvedValue([{ name: 'redis', status: 'error', running: false }])
  for (const job of [api.upgrade, api.upgradeAll, api.doctor]) job.mockResolvedValue('job')
})
afterEach(cleanup)

it('upgrades one package, then refreshes', async () => {
  const view = show([pkg('node'), pkg('firefox', { isCask: true })])
  expect(view.getByRole('status').textContent).toBe('updates.subtitleCanUpgrade:2')
  expect(view.getByRole('heading', { level: 1 }).textContent).toBe('dashboard.title')
  fireEvent.click(view.getByRole('button', { name: 'common.upgrade firefox' }))
  expect((view.getByText('common.upgradeAll') as HTMLButtonElement).disabled).toBe(true)
  await waitFor(() => expect(api.upgrade).toHaveBeenCalledWith('firefox', true))
  await waitFor(() => expect(bump).toHaveBeenCalled())
  expect((view.getByText('common.upgradeAll') as HTMLButtonElement).disabled).toBe(false)
})

it('upgrades everything', async () => {
  const view = show([pkg('node')])
  fireEvent.click(view.getByText('common.upgradeAll'))
  await waitFor(() => expect(bump).toHaveBeenCalled())
  expect(api.upgradeAll).toHaveBeenCalledOnce()
})

it('reviews the updates from the banner', () => {
  const view = show([pkg('node')])
  fireEvent.click(view.getByText('dashboard.review'))
  expect(props.onNavigate).toHaveBeenCalledWith('updates')
  cleanup()
  expect(show([]).queryByText('dashboard.review')).toBeNull()
})

it('shows the smug bee only when everything is up to date, and never a second bee', () => {
  const beeCount = (view: ReturnType<typeof show>) => view.container.querySelectorAll('svg.bee').length
  expect(beeCount(show([pkg('node')]))).toBe(0)
  cleanup()
  expect(beeCount(show([]))).toBe(1)
})

it('lists six updates at most', () => {
  const view = show(Array.from({ length: 8 }, (_, i) => pkg(`p${i}`)))
  expect(view.getAllByRole('button', { name: /^common.upgrade p/ })).toHaveLength(6)
})

it("doesn't offer to upgrade snoozed or pinned packages", () => {
  snoozed.add('node')
  const view = show([pkg('node'), pkg('terraform', { pinned: true })])
  expect(view.queryByText('node')).toBeNull()
  expect(view.getByText('common.badgePinned')).toBeTruthy()
  expect(view.queryByText('common.upgradeAll')).toBeNull()
})

it('only says everything is up to date once it has checked', () => {
  const heading = (view: ReturnType<typeof show>) => view.getByRole('status').textContent
  expect(heading(show(null))).toBe('updates.checking')
  cleanup()
  expect(heading(show(null, 'offline'))).toBe('updates.subtitleError')
  cleanup()
  const upToDate = show([])
  expect(heading(upToDate)).toBe('updates.subtitleUpToDate')
  expect(upToDate.queryByText('updates.title')).toBeNull()
})

it('waits for the update check before asking brew for more', async () => {
  servicesSignal.value = { services: [], loading: true, error: null }
  const view = show(null)
  expect(api.cacheInfo).not.toHaveBeenCalled()
  outdatedSignal.value = { items: [], loading: false, error: null }
  await waitFor(() => expect(view.getByText('1.2 GB')).toBeTruthy())
  // Later polls replace the list without loading everything again.
  outdatedSignal.value = { items: [], loading: false, error: null }
  expect(api.cacheInfo).toHaveBeenCalledOnce()
  bump()
  await waitFor(() => expect(api.services).toHaveBeenCalled())
  await waitFor(() => expect(view.getByText('dashboard.servicesFailed').textContent).toContain('1'))
})

it('searches for what was typed, ignoring an empty search', () => {
  const view = show([])
  const input = view.getByRole('searchbox')
  fireEvent.submit(input.closest('form')!)
  expect(props.onSearch).not.toHaveBeenCalled()
  fireEvent.input(input, { target: { value: ' wget ' } })
  fireEvent.submit(input.closest('form')!)
  expect(props.onSearch).toHaveBeenCalledWith('wget')
})

it('scans for vulnerabilities and shows the count', async () => {
  api.scanVulnerabilities.mockResolvedValue([
    { name: 'a', open: [{}, {}] },
    { name: 'b', open: [] },
  ])
  const view = show([])
  fireEvent.click(view.getByText('dashboard.scan'))
  await waitFor(() => expect(view.getByText('dashboard.vulnerable').textContent).toContain('1'))
  fireEvent.click(view.getByText('dashboard.vulnerable'))
  expect(props.onNavigate).toHaveBeenCalledWith('security')
})

it('says when the scan fails', async () => {
  api.scanVulnerabilities.mockRejectedValue(new Error('no network'))
  const view = show([])
  fireEvent.click(view.getByText('dashboard.scan'))
  await waitFor(() => expect(view.container.textContent).toContain('no network'))
  expect(view.getByText('dashboard.scan')).toBeTruthy()
})

it('shows the latest things mead did, newest first, and more when there are no updates', async () => {
  const history = Array.from({ length: 9 }, (_, i) => ({
    time: `2026-12-0${i + 1}T09:00:00Z`,
    action: 'install',
    name: `pkg${i}`,
    success: i !== 8,
  }))
  api.getUserData.mockResolvedValue({ history })
  const names = (view: ReturnType<typeof show>) => view.queryAllByText(/^pkg/).map((e) => e.textContent)
  const withUpdates = show([pkg('node')])
  await waitFor(() => expect(names(withUpdates)).toEqual(['pkg8', 'pkg7', 'pkg6', 'pkg5', 'pkg4']))
  cleanup()
  const upToDate = show([])
  await waitFor(() => expect(names(upToDate)).toHaveLength(8))
})

it('opens the matching page from each number', () => {
  const view = show([pkg('node')])
  fireEvent.click(view.getByText('dashboard.statCasksInstalled'))
  expect(props.onNavigateInstalled).toHaveBeenCalledWith('cask')
  fireEvent.click(view.getByText('dashboard.deprecated'))
  expect(props.onNavigateInstalled).toHaveBeenCalledWith('deprecated')
  fireEvent.click(view.getByText('dashboard.disabled'))
  expect(props.onNavigateInstalled).toHaveBeenCalledWith('disabled')
  fireEvent.click(view.getByText('maintenance.downloadCache'))
  expect(props.onNavigate).toHaveBeenCalledWith('maintenance')
  fireEvent.click(view.getByText('dashboard.runDoctor'))
  expect(api.doctor).toHaveBeenCalledOnce()
  fireEvent.click(view.getByText('node'))
  expect(view.getByRole('dialog').textContent).toBe('node')
})

const caskIssue = (name: string, over = {}) => ({
  name,
  kind: 'missing-app',
  version: '1',
  missing: [],
  folder: '/Applications',
  uninstallSteps: [],
  skipped: false,
  ...over,
})

it('counts broken casks in the health panel, leaving out skipped ones and a different version', async () => {
  api.checkCasks.mockResolvedValue({
    checked: 5,
    issues: [
      caskIssue('firefox'),
      caskIssue('zoom', { kind: 'incomplete' }),
      caskIssue('slack', { skipped: true }),
      caskIssue('alfred', { kind: 'version-differs' }),
      caskIssue('raycast', { kind: 'renamed' }),
    ],
  })
  const view = show([pkg('node')])
  const row = view.getByText('dashboard.brokenCasks').closest('button') as HTMLElement
  await waitFor(() => expect(row.textContent).toBe('dashboard.brokenCasks2'))
})

it('shows a dash for broken casks until they are looked at, and when that fails', async () => {
  api.checkCasks.mockRejectedValue(new Error('no brew'))
  const view = show([pkg('node')])
  const row = view.getByText('dashboard.brokenCasks').closest('button') as HTMLElement
  await waitFor(() => expect(api.checkCasks).toHaveBeenCalled())
  expect(row.textContent).toBe('dashboard.brokenCasks\u2013')
})

it('opens the Repair tab from the broken casks row', () => {
  openRepairTabSignal.value = false
  const view = show([pkg('node')])
  fireEvent.click(view.getByText('dashboard.brokenCasks'))
  expect(props.onNavigate).toHaveBeenCalledWith('maintenance')
  expect(openRepairTabSignal.value).toBe(true)
  openRepairTabSignal.value = false
})

it('explains how to install Homebrew when it is missing', () => {
  systemInfoSignal.value = { info: null, loading: false, error: 'brew not found' } as never
  expect(show(null).getByText('dashboard.installHint')).toBeTruthy()
})

it('offers the setup checklist when Homebrew is missing', () => {
  systemInfoSignal.value = { info: null, loading: false, error: 'brew not found' } as never
  api.setupCheck.mockResolvedValue({ checks: [], attention: 0 })
  setupChecklistOpenSignal.value = false
  fireEvent.click(show(null).getByText('setup.checkMySetup'))
  expect(setupChecklistOpenSignal.value).toBe(true)
  expect(api.setupCheck).toHaveBeenCalled()
})

it('shows a helpful empty state in Recent activity, with links and no extra bee', async () => {
  const view = show([pkg('node')])
  expect(await view.findByText('dashboard.noActivityHint')).toBeTruthy()
  expect(view.container.querySelectorAll('svg.bee').length).toBe(0)
  fireEvent.click(view.getByText('dashboard.searchPlaceholder'))
  expect(props.onNavigate).toHaveBeenCalledWith('search')
  fireEvent.click(view.getByText('app.viewTitles.history'))
  expect(props.onNavigate).toHaveBeenCalledWith('history')
})

const firefoxOpen = { cask: 'firefox', name: 'Firefox', path: '/Applications/Firefox.app', bundleId: '' }

it('asks before upgrading a cask whose app is open, and leaves it alone on cancel', async () => {
  api.runningApps.mockResolvedValue([firefoxOpen])
  confirm.mockResolvedValue({ ok: false, checked: [] })
  const view = show([pkg('firefox', { isCask: true })])
  fireEvent.click(view.getByRole('button', { name: 'common.upgrade firefox' }))
  await waitFor(() => expect(confirm).toHaveBeenCalledOnce())
  expect(confirm.mock.calls[0][0]).toMatchObject({ apps: [firefoxOpen] })
  expect(api.upgrade).not.toHaveBeenCalled()
  await waitFor(() => expect(bump).toHaveBeenCalled())
})

it('asks before Upgrade all about the open apps of the casks it would upgrade', async () => {
  api.runningAppsForUpgradeAll.mockResolvedValue([firefoxOpen])
  confirm.mockResolvedValue({ ok: true, checked: [], quit: true })
  const view = show([pkg('firefox', { isCask: true })])
  fireEvent.click(view.getByText('common.upgradeAll'))
  await waitFor(() => expect(api.upgradeAll).toHaveBeenCalledOnce())
  expect(api.quitApps).toHaveBeenCalledWith(['firefox'])
})

it('counts the duplicate installs in the health panel and opens the Duplicates tab', async () => {
  api.findDuplicates.mockResolvedValue([{ id: 'a' }, { id: 'b' }])
  openDuplicatesTabSignal.value = false
  const view = show([pkg('node')])
  const row = view.getByText('dashboard.duplicates').closest('button') as HTMLElement
  await waitFor(() => expect(row.textContent).toBe('dashboard.duplicates2'))
  fireEvent.click(row)
  expect(props.onNavigate).toHaveBeenCalledWith('maintenance')
  expect(openDuplicatesTabSignal.value).toBe(true)
  openDuplicatesTabSignal.value = false
})

it('shows a dash for duplicates until they are looked at, and when that fails', async () => {
  api.findDuplicates.mockRejectedValue(new Error('no brew'))
  const view = show([pkg('node')])
  const row = view.getByText('dashboard.duplicates').closest('button') as HTMLElement
  await waitFor(() => expect(api.findDuplicates).toHaveBeenCalled())
  expect(row.textContent).toBe('dashboard.duplicates\u2013')
})
