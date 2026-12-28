// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact'
import {
  fakeSnapshotDiff,
  fakeSnapshotRestore,
  fakeSnapshotRestoreDone,
  fakeSnapshotSettings,
  fakeSnapshots,
} from '../test/snapshotFixtures'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: Record<string, unknown>) => (o && Object.keys(o).length ? `${key}:${JSON.stringify(o)}` : key),
  }),
}))
const m = vi.hoisted(() => ({
  runAction: vi.fn(),
  notify: vi.fn(),
  bump: vi.fn(),
  confirm: vi.fn(),
  uninstallMany: vi.fn(),
  api: {
    snapshots: vi.fn(),
    snapshotSettings: vi.fn(),
    setSnapshotSettings: vi.fn(),
    saveSnapshot: vi.fn(),
    deleteSnapshot: vi.fn(),
    snapshotDiff: vi.fn(),
    previewSnapshotRestore: vi.fn(),
    restoreSnapshot: vi.fn(),
    exportSnapshot: vi.fn(),
    revealSnapshots: vi.fn(),
  },
}))
vi.mock('../lib/api', () => ({ api: m.api }))
vi.mock('../context/JobsContext', () => ({ useJobs: () => ({ runAction: m.runAction, notify: m.notify }) }))
vi.mock('../context/ConfirmContext', () => ({ useConfirm: () => m.confirm }))
vi.mock('../lib/useUninstall', () => ({ useUninstallMany: () => m.uninstallMany }))
vi.mock('../context/RefreshSignal', async () => {
  const { untracked, useSignalEffect } = await import('@preact/signals')
  return {
    bump: m.bump,
    useRefreshEffect: (fn: () => void) => useSignalEffect(() => untracked(fn)),
  }
})

import Snapshots from './Snapshots'

const aria = (key: string, id: string) => `${key}:${JSON.stringify({ when: new Date(id).toLocaleString() })}`
const oldest = fakeSnapshots[2]
const panelName = /snapshots\.(diff|restore)Label/
const findPanel = () => screen.findByRole('region', { name: panelName })
const button = (name: string) => screen.getByRole('button', { name })

beforeEach(() => {
  vi.resetAllMocks()
  m.api.snapshots.mockResolvedValue(fakeSnapshots)
  m.api.snapshotSettings.mockResolvedValue(fakeSnapshotSettings)
  m.api.setSnapshotSettings.mockResolvedValue(undefined)
  m.api.saveSnapshot.mockResolvedValue(fakeSnapshots[0])
  m.api.deleteSnapshot.mockResolvedValue(undefined)
  m.api.snapshotDiff.mockResolvedValue(fakeSnapshotDiff)
  m.api.previewSnapshotRestore.mockResolvedValue(fakeSnapshotRestore)
  m.api.restoreSnapshot.mockResolvedValue('job-1')
  m.api.exportSnapshot.mockResolvedValue('/d/Brewfile')
  m.api.revealSnapshots.mockResolvedValue(undefined)
  m.confirm.mockResolvedValue({ ok: true, checked: [] })
  m.uninstallMany.mockResolvedValue({ needElevation: [], retried: [] })
  m.runAction.mockImplementation(async (fn: () => Promise<string>) => {
    await fn()
    return { status: 'success' }
  })
})
afterEach(cleanup)

async function ready() {
  render(<Snapshots />)
  await screen.findByText(new Date(oldest.taken).toLocaleString())
}

it('lists the snapshots with why each was taken and what changed, and says where they are kept', async () => {
  await ready()
  expect(screen.getAllByRole('row')).toHaveLength(4) // header and three
  expect(screen.getByText('snapshots.reasonManual')).toBeTruthy()
  expect(screen.getByText('snapshots.reasonUpgradeAll')).toBeTruthy()
  expect(screen.getByText('snapshots.reasonAuto')).toBeTruthy()
  expect(screen.getByText('snapshots.changeFirst')).toBeTruthy()
  expect(screen.getByText('snapshots.changeNone')).toBeTruthy()
  expect(screen.getByText('snapshots.change_added:{"count":2}')).toBeTruthy()
  expect(screen.getByText('snapshots.change_removed:{"count":1}')).toBeTruthy()
  expect(screen.getByText(fakeSnapshotSettings.dir)).toBeTruthy()
  expect(screen.getByText('snapshots.privacy', { exact: false })).toBeTruthy()
})

it('shows an empty state when there are none, and an error with a retry', async () => {
  m.api.snapshots.mockResolvedValueOnce([])
  render(<Snapshots />)
  expect(await screen.findByText('snapshots.emptyTitle')).toBeTruthy()
  cleanup()
  m.api.snapshots.mockRejectedValueOnce('mead has nowhere to keep snapshots')
  render(<Snapshots />)
  expect((await screen.findByRole('alert')).textContent).toContain('nowhere to keep')
})

it('takes a snapshot and reloads the list', async () => {
  await ready()
  fireEvent.click(button('snapshots.takeButton'))
  await waitFor(() => expect(m.notify).toHaveBeenCalledWith('success', 'snapshots.savedToast'))
  expect(m.api.saveSnapshot).toHaveBeenCalled()
  expect(m.api.snapshots).toHaveBeenCalledTimes(2)
  m.api.saveSnapshot.mockRejectedValueOnce('brew is broken')
  fireEvent.click(button('snapshots.takeButton'))
  await waitFor(() => expect(m.notify).toHaveBeenCalledWith('error', 'brew is broken'))
})

it('turns the automatic snapshot off and changes how many to keep', async () => {
  await ready()
  fireEvent.click(screen.getByRole('checkbox', { name: /snapshots.autoLabel/ }))
  await waitFor(() => expect(m.api.setSnapshotSettings).toHaveBeenCalledWith(false, 30))
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '10' } })
  await waitFor(() => expect(m.api.setSnapshotSettings).toHaveBeenLastCalledWith(true, 10))
  m.api.setSnapshotSettings.mockRejectedValueOnce('keep between 1 and 365')
  fireEvent.click(screen.getByRole('checkbox', { name: /snapshots.autoLabel/ }))
  await waitFor(() => expect(m.notify).toHaveBeenCalledWith('error', 'keep between 1 and 365'))
})

it('compares a snapshot with now in plain words: added, removed, different version', async () => {
  await ready()
  fireEvent.click(button(aria('snapshots.compareAria', oldest.taken)))
  const region = await findPanel()
  expect(m.api.snapshotDiff).toHaveBeenCalledWith(oldest.id)
  const r = within(region)
  expect(await r.findByText('snapshots.addedHeading:{"count":3}')).toBeTruthy()
  expect(r.getByText('snapshots.removedHeading:{"count":2}')).toBeTruthy()
  expect(r.getByText('snapshots.updatedHeading:{"count":2}')).toBeTruthy()
  // Every kind is named: tap, formula, cask and editor extension.
  expect(r.getByText('hashicorp/tap')).toBeTruthy()
  expect(r.getByText('golang.go')).toBeTruthy()
  expect(r.getAllByText('snapshots.kindCask').length).toBeGreaterThan(0)
  expect(r.getByText('snapshots.versionChange:{"from":"2.50.0","to":"2.52.0"}')).toBeTruthy()
  expect(m.runAction).not.toHaveBeenCalled()
  fireEvent.click(r.getByRole('button', { name: 'snapshots.close' }))
  expect(screen.queryByRole('region', { name: panelName })).toBeNull()
})

it('says so when nothing differs, and when the comparison fails', async () => {
  m.api.snapshotDiff.mockResolvedValueOnce({ ...fakeSnapshotDiff, added: [], removed: [], updated: [], same: 55 })
  await ready()
  fireEvent.click(button(aria('snapshots.compareAria', oldest.taken)))
  expect(await screen.findByText('snapshots.diffNothing:{"same":55}')).toBeTruthy()
  m.api.snapshotDiff.mockRejectedValueOnce('brew is broken')
  fireEvent.click(button(aria('snapshots.compareAria', fakeSnapshots[0].taken)))
  expect((await screen.findByRole('alert')).textContent).toContain('brew is broken')
})

it('previews a restore without changing anything, and never ticks what was added since', async () => {
  await ready()
  fireEvent.click(button(aria('snapshots.restoreAria', oldest.taken)))
  const region = await findPanel()
  const r = within(region)
  expect(await r.findByText('moveMac.sectionInstall:{"count":1}')).toBeTruthy()
  expect(r.getByText('snapshots.restoreNote')).toBeTruthy()
  expect(m.api.restoreSnapshot).not.toHaveBeenCalled()
  const boxes = r.getAllByRole('checkbox') as HTMLInputElement[]
  expect(boxes).toHaveLength(2)
  expect(boxes.every((b) => !b.checked)).toBe(true)
  expect((r.getByRole('button', { name: /snapshots.removeSelected/ }) as HTMLButtonElement).disabled).toBe(true)
})

it('asks before installing what is missing, then runs one job and looks again', async () => {
  await ready()
  fireEvent.click(button(aria('snapshots.restoreAria', oldest.taken)))
  const install = await screen.findByRole('button', { name: /snapshots.installMissing/ })
  m.api.previewSnapshotRestore.mockResolvedValue(fakeSnapshotRestoreDone)
  fireEvent.click(install)
  await screen.findByText('snapshots.restoreDone')
  const ask = m.confirm.mock.calls[0][0]
  expect(ask.title).toContain('snapshots.confirmRestoreTitle')
  expect(ask.body).toContain('wget')
  expect(ask.danger).toBeUndefined()
  expect(m.api.restoreSnapshot).toHaveBeenCalledWith(oldest.id)
  expect(m.bump).toHaveBeenCalled()
  expect(await screen.findByText('snapshots.nothingToInstall')).toBeTruthy()
})

it('does nothing when the confirm is refused, and reports a restore that failed', async () => {
  await ready()
  fireEvent.click(button(aria('snapshots.restoreAria', oldest.taken)))
  const install = await screen.findByRole('button', { name: /snapshots.installMissing/ })
  m.confirm.mockResolvedValueOnce({ ok: false, checked: [] })
  fireEvent.click(install)
  await waitFor(() => expect(m.confirm).toHaveBeenCalled())
  expect(m.api.restoreSnapshot).not.toHaveBeenCalled()
  m.runAction.mockImplementationOnce(async (fn: () => Promise<string>) => {
    await fn()
    return { status: 'error' }
  })
  fireEvent.click(install)
  expect((await screen.findByRole('alert')).textContent).toBe('snapshots.restoreFailed')
})

it('removes what was added since only when asked, only the ticked ones, after a danger confirm', async () => {
  await ready()
  fireEvent.click(button(aria('snapshots.restoreAria', oldest.taken)))
  const region = within(await findPanel())
  const ripgrep = await region.findByRole('checkbox', { name: /ripgrep/ })
  fireEvent.click(ripgrep)
  const remove = region.getByRole('button', { name: /snapshots.removeSelected/ })
  fireEvent.click(remove)
  await waitFor(() => expect(m.uninstallMany).toHaveBeenCalled())
  expect(m.confirm.mock.calls[0][0].danger).toBe(true)
  expect(m.uninstallMany.mock.calls[0][0]).toEqual([{ name: 'ripgrep', isCask: false, zap: false }])
  expect(m.uninstallMany.mock.calls[0][1](['x']).title).toBe('installed.elevateUninstallTitle')
  expect(m.api.restoreSnapshot).not.toHaveBeenCalled()
  expect(m.bump).toHaveBeenCalled()
})

it('does not uninstall when the confirm is refused', async () => {
  await ready()
  fireEvent.click(button(aria('snapshots.restoreAria', oldest.taken)))
  const region = within(await findPanel())
  fireEvent.click(await region.findByRole('checkbox', { name: /iterm2/ }))
  m.confirm.mockResolvedValueOnce({ ok: false, checked: [] })
  fireEvent.click(region.getByRole('button', { name: /snapshots.removeSelected/ }))
  await waitFor(() => expect(m.confirm).toHaveBeenCalled())
  expect(m.uninstallMany).not.toHaveBeenCalled()
})

it('exports a snapshot as a Brewfile and shows where it went', async () => {
  await ready()
  fireEvent.click(button(aria('snapshots.exportAria', oldest.taken)))
  await waitFor(() =>
    expect(m.notify).toHaveBeenCalledWith('success', 'snapshots.exportedToast:{"path":"/d/Brewfile"}')
  )
  m.api.exportSnapshot.mockResolvedValueOnce('')
  m.notify.mockClear()
  fireEvent.click(button(aria('snapshots.exportAria', oldest.taken)))
  await waitFor(() => expect(m.api.exportSnapshot).toHaveBeenCalledTimes(2))
  expect(m.notify).not.toHaveBeenCalled()
  m.api.exportSnapshot.mockRejectedValueOnce('no space')
  fireEvent.click(button(aria('snapshots.exportAria', oldest.taken)))
  await waitFor(() => expect(m.notify).toHaveBeenCalledWith('error', 'no space'))
})

it('deletes a snapshot after a confirm, and closes the panel that was showing it', async () => {
  await ready()
  fireEvent.click(button(aria('snapshots.compareAria', oldest.taken)))
  await findPanel()
  m.confirm.mockResolvedValueOnce({ ok: false, checked: [] })
  fireEvent.click(button(aria('snapshots.deleteAria', oldest.taken)))
  await waitFor(() => expect(m.confirm).toHaveBeenCalled())
  expect(m.api.deleteSnapshot).not.toHaveBeenCalled()
  fireEvent.click(button(aria('snapshots.deleteAria', oldest.taken)))
  await waitFor(() => expect(m.api.deleteSnapshot).toHaveBeenCalledWith(oldest.id))
  expect(m.confirm.mock.calls[1][0].danger).toBe(true)
  await waitFor(() => expect(screen.queryByRole('region', { name: panelName })).toBeNull())
  m.api.deleteSnapshot.mockRejectedValueOnce('no such snapshot')
  fireEvent.click(button(aria('snapshots.deleteAria', oldest.taken)))
  await waitFor(() => expect(m.notify).toHaveBeenCalledWith('error', 'no such snapshot'))
})

it('shows the folder', async () => {
  await ready()
  fireEvent.click(button('snapshots.reveal'))
  expect(m.api.revealSnapshots).toHaveBeenCalled()
})
