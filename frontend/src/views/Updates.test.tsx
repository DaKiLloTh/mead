// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { resolvedLanguage: 'en' } }),
}))
vi.mock('../components/ReleaseNotes', () => ({
  default: (p: { name: string; isCask: boolean }) => <div>notes for {p.name}</div>,
}))
const { api } = vi.hoisted(() => ({
  api: { outdated: vi.fn(), upgrade: vi.fn(), upgradeAll: vi.fn(), includeCasks: vi.fn(), setIncludeCasks: vi.fn() },
}))
vi.mock('../lib/api', () => ({ api }))
vi.mock('../components/PackageDetailModal', () => ({ default: () => null }))
vi.mock('../components/UpgradePreview', () => ({
  default: (p: { greedy: { autoUpdates: boolean; latest: boolean }; onClose: () => void; onUpgrade: () => void }) => (
    <div role="dialog">
      greedy:{String(p.greedy.autoUpdates)},{String(p.greedy.latest)}
      <button onClick={p.onClose}>close preview</button>
      <button onClick={p.onUpgrade}>go ahead</button>
    </div>
  ),
}))
// A test can swap in its own runAction to hold a job open.
const jobs = vi.hoisted(() => ({
  runAction: async (action: () => Promise<string>): Promise<unknown> => void (await action()),
}))
vi.mock('../context/JobsContext', () => ({
  useJobs: () => ({ runAction: (action: () => Promise<string>) => jobs.runAction(action) }),
}))
vi.mock('../context/UserDataContext', () => ({ useUserData: () => ({ snoozedUntil: () => null }) }))
vi.mock('../context/RefreshSignal', async () => {
  const { signal } = await import('@preact/signals')
  return { bump: vi.fn(), refreshSignal: signal(0) }
})
vi.mock('../context/OutdatedSignal', async () => {
  const { signal } = await import('@preact/signals')
  const node = { name: 'node', isCask: false, installedVersions: ['1'], currentVersion: '2', pinned: false }
  const outdatedSignal = signal({ items: [node], loading: false, error: null })
  return { outdatedSignal, useOutdated: () => outdatedSignal.value }
})

import Updates from './Updates'
import { outdatedSignal } from '../context/OutdatedSignal'
import { installedPackagesSignal } from '../context/InstalledPackagesSignal'
import { attachedSignal, chatDraftSignal, chatEnabledSignal, resetChatForTests } from '../context/AssistantChatSignal'

beforeEach(() => {
  cleanup()
  vi.resetAllMocks()
  api.outdated.mockResolvedValue([])
  api.includeCasks.mockResolvedValue({ autoUpdates: false, latest: false })
  api.setIncludeCasks.mockResolvedValue(undefined)
})

it('previews before upgrading, and can be closed', async () => {
  render(<Updates />)
  fireEvent.click(screen.getByText('updates.preview'))
  expect((await screen.findByRole('dialog')).textContent).toContain('greedy:false,false')
  fireEvent.click(screen.getByText('close preview'))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(api.upgradeAll).not.toHaveBeenCalled()

  fireEvent.click(screen.getByText('updates.preview'))
  fireEvent.click(await screen.findByText('go ahead'))
  await waitFor(() => expect(api.upgradeAll).toHaveBeenCalledExactlyOnceWith({ autoUpdates: false, latest: false }))
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('upgrades straight away from Upgrade all', async () => {
  render(<Updates />)
  fireEvent.click(screen.getByText('common.upgradeAll'))
  await waitFor(() => expect(api.upgradeAll).toHaveBeenCalledOnce())
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('starts with the switches as they were saved', async () => {
  api.includeCasks.mockResolvedValue({ autoUpdates: false, latest: true })
  render(<Updates />)
  await waitFor(() =>
    expect((screen.getByLabelText('updates.includeLatestCasks') as HTMLInputElement).checked).toBe(true)
  )
  expect((screen.getByLabelText('updates.includeAutoUpdatingCasks') as HTMLInputElement).checked).toBe(false)
  await waitFor(() => expect(api.outdated).toHaveBeenCalledWith({ autoUpdates: false, latest: true }))
})

it('saves each switch on its own and asks for the matching casks', async () => {
  api.outdated.mockResolvedValue([
    { name: 'slack', isCask: true, installedVersions: ['1'], currentVersion: '2', pinned: false },
  ])
  render(<Updates />)
  fireEvent.click(screen.getByLabelText('updates.includeAutoUpdatingCasks'))
  await waitFor(() => expect(api.setIncludeCasks).toHaveBeenLastCalledWith({ autoUpdates: true, latest: false }))
  await waitFor(() => expect(api.outdated).toHaveBeenLastCalledWith({ autoUpdates: true, latest: false }))
  fireEvent.click(screen.getByLabelText('updates.includeLatestCasks'))
  await waitFor(() => expect(api.setIncludeCasks).toHaveBeenLastCalledWith({ autoUpdates: true, latest: true }))
  await waitFor(() => expect(api.outdated).toHaveBeenLastCalledWith({ autoUpdates: true, latest: true }))
  fireEvent.click(screen.getByText('updates.preview'))
  expect((await screen.findByRole('dialog')).textContent).toContain('greedy:true,true')
})

const item = (name: string, over = {}) => ({
  name,
  isCask: false,
  installedVersions: ['1'],
  currentVersion: '2',
  pinned: false,
  heldDays: 0,
  securityFix: false,
  ...over,
})

it('lists held updates after the ready ones, with the days left, and counts them apart', () => {
  outdatedSignal.value = { items: [item('held-one', { heldDays: 2 }), item('ready')], loading: false, error: null }
  render(<Updates />)
  const names = screen.getAllByRole('row').map((r) => r.textContent ?? '')
  expect(names[1]).toContain('ready')
  expect(names[2]).toContain('held-one')
  expect(names[2]).toContain('updates.heldBadge')
  expect(names[1]).not.toContain('updates.heldBadge')
  expect(screen.getByText(/updates.subtitleCanUpgrade/)).toBeTruthy()
  expect(screen.getByText(/updates.subtitleHeldSuffix/)).toBeTruthy()
  // A held update can still be upgraded by hand.
  expect(screen.getAllByText('common.upgrade')).toHaveLength(2)
})

it('has nothing to upgrade all when everything is held', () => {
  outdatedSignal.value = { items: [item('held-one', { heldDays: 3 })], loading: false, error: null }
  render(<Updates />)
  expect(screen.getByText('updates.subtitleUpToDate', { exact: false })).toBeTruthy()
  expect(screen.queryByText('common.upgradeAll')).toBeNull()
  expect(screen.queryByText('updates.preview')).toBeNull()
  expect(screen.getByText('held-one')).toBeTruthy()
})

it('marks an update that skipped the wait because it fixes a vulnerability', () => {
  outdatedSignal.value = { items: [item('curl', { securityFix: true })], loading: false, error: null }
  render(<Updates />)
  expect(screen.getByText('updates.securityFix')).toBeTruthy()
  expect(screen.getByText('common.upgradeAll')).toBeTruthy()
})

it('opens the release notes of one package at a time, and closes them again', () => {
  outdatedSignal.value = { items: [item('a'), item('b')], loading: false, error: null }
  render(<Updates />)
  const [toggleA, toggleB] = screen.getAllByRole('button', { name: /releaseNotes.toggle/ })
  expect(screen.queryByText(/notes for/)).toBeNull()
  expect(toggleA.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(toggleA)
  expect(screen.getByText('notes for a')).toBeTruthy()
  expect(toggleA.getAttribute('aria-expanded')).toBe('true')
  fireEvent.click(toggleB)
  expect(screen.queryByText('notes for a')).toBeNull()
  expect(screen.getByText('notes for b')).toBeTruthy()
  fireEvent.click(screen.getAllByRole('button', { name: /releaseNotes.toggle/ })[1])
  expect(screen.queryByText(/notes for/)).toBeNull()
})

it('opens release notes on a raised row', async () => {
  render(<Updates />)
  expect(screen.getByTestId('updates-summary').textContent).toContain('updates.subtitleCanUpgrade')
  fireEvent.click(screen.getAllByLabelText('releaseNotes.toggle')[0])
  const notes = await screen.findByText(/notes for/)
  expect(notes.closest('td')?.className).toContain('bg-surface-hi')
})

it('says why an outdated package is deprecated, and what to use instead', () => {
  outdatedSignal.value = {
    items: [item('old-tool'), item('fine'), item('old-tool', { isCask: true })],
    loading: false,
    error: null,
  }
  installedPackagesSignal.value = {
    packages: [
      {
        name: 'old-tool',
        isCask: false,
        deprecation: {
          disabled: true,
          reason: 'repo_archived',
          deprecatedOn: '',
          disableOn: '',
          replacement: 'new-tool',
          replacementIsCask: false,
        },
      },
    ],
    loading: false,
    error: null,
  } as unknown as typeof installedPackagesSignal.value
  render(<Updates />)
  const notices = screen.getAllByTestId('deprecation-notice')
  expect(notices).toHaveLength(1)
  expect(notices[0].closest('tr')?.textContent).toContain('old-tool')
  expect(notices[0].textContent).toContain('deprecation.noticeDisabled')
  expect(notices[0].textContent).toContain('deprecation.noticeUse')
})

it('offers Ask Meadow on an outdated row only while Meadow is on', () => {
  resetChatForTests()
  outdatedSignal.value = {
    items: [{ name: 'node', isCask: false, installedVersions: ['1'], currentVersion: '2', pinned: false }],
    loading: false,
    error: null,
  } as never
  const off = render(<Updates />)
  expect(screen.queryByRole('button', { name: /assistant.askAbout/ })).toBeNull()
  off.unmount()
  chatEnabledSignal.value = true
  render(<Updates />)
  const buttons = screen.getAllByRole('button', { name: /assistant.askAbout/ })
  expect(buttons.length).toBeGreaterThan(0)
  fireEvent.click(buttons[0])
  expect(chatDraftSignal.value).toBe('assistant.askOutdated')
  expect(attachedSignal.value?.detail).toBe('outdated formula: node, installed 1, latest 2')
  resetChatForTests()
})

it('keeps the Upgrade of each row off while its own job is queued or running', async () => {
  const defaultRun = jobs.runAction
  const held: Record<string, () => void> = {}
  api.upgrade.mockImplementation(async (name: string) => name)
  jobs.runAction = async (action) => {
    const name = await action()
    await new Promise<void>((resolve) => (held[name] = resolve))
    return { status: 'success' }
  }
  try {
    outdatedSignal.value = { items: [item('one'), item('two')], loading: false, error: null }
    render(<Updates />)
    const buttons = () => Array.from(document.querySelectorAll<HTMLButtonElement>('[data-guide="updates-row-upgrade"]'))
    fireEvent.click(buttons()[0]!)
    await waitFor(() => expect(buttons()[0]!.disabled).toBe(true))
    fireEvent.click(buttons()[1]!)
    await waitFor(() => expect(buttons()[1]!.disabled).toBe(true))
    expect(buttons()[0]!.disabled).toBe(true)
    // The second job ending leaves the first row busy; the first ending leaves the second busy.
    held['two']!()
    await waitFor(() => expect(buttons()[1]!.disabled).toBe(false))
    expect(buttons()[0]!.disabled).toBe(true)
    fireEvent.click(buttons()[1]!)
    await waitFor(() => expect(buttons()[1]!.disabled).toBe(true))
    held['one']!()
    await waitFor(() => expect(buttons()[0]!.disabled).toBe(false))
    expect(buttons()[1]!.disabled).toBe(true)
    held['two']!()
    await waitFor(() => expect(buttons()[1]!.disabled).toBe(false))
  } finally {
    jobs.runAction = defaultRun
  }
})
