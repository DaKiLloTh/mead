// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import { fakeManagers } from '../test/armMoveFixtures'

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
  api: { versionManagers: vi.fn(), syncVersionManager: vi.fn() },
}))
vi.mock('../lib/api', () => ({ api: m.api }))
vi.mock('../context/JobsContext', () => ({ useJobs: () => ({ runAction: m.runAction, notify: m.notify }) }))
vi.mock('../context/ConfirmContext', () => ({ useConfirm: () => m.confirm }))
vi.mock('../context/RefreshSignal', () => ({ bump: m.bump }))

import VersionManagersCard from './VersionManagersCard'

beforeEach(() => {
  m.api.versionManagers.mockResolvedValue(fakeManagers)
  m.api.syncVersionManager.mockResolvedValue('job-1')
  m.confirm.mockResolvedValue({ ok: true, checked: [] })
  m.runAction.mockResolvedValue({ status: 'success' })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const syncButton = (name: string) =>
  screen.findByRole('button', { name: `versionSync.sync:${JSON.stringify({ name })}` })

it('lists only the managers that are installed', async () => {
  render(<VersionManagersCard />)
  await syncButton('nodenv')
  expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(2)
  expect(screen.getByText('versionSync.needsSync')).toBeTruthy()
  expect(screen.getByText('versionSync.upToDate')).toBeTruthy()
  expect(screen.getByText(/versionSync.stateNotSynced/)).toBeTruthy()
  expect(screen.getByText(/versionSync.broken/).textContent).toContain('"count":1')
})

it('draws nothing when none is installed, or the look fails', async () => {
  m.api.versionManagers.mockResolvedValueOnce([fakeManagers[2]])
  const { container, unmount } = render(<VersionManagersCard />)
  await waitFor(() => expect(m.api.versionManagers).toHaveBeenCalled())
  await new Promise((r) => setTimeout(r, 10))
  expect(container.querySelector('section')).toBeNull()
  unmount()
  m.api.versionManagers.mockRejectedValueOnce('boom')
  const again = render(<VersionManagersCard />)
  await new Promise((r) => setTimeout(r, 10))
  expect(again.container.querySelector('section')).toBeNull()
})

it('asks first, naming the folder, and runs the sync as a job only when confirmed', async () => {
  m.confirm.mockResolvedValueOnce({ ok: false, checked: [] })
  render(<VersionManagersCard />)
  const button = await syncButton('nodenv')
  fireEvent.click(button)
  await waitFor(() => expect(m.confirm).toHaveBeenCalledTimes(1))
  const opts = m.confirm.mock.calls[0][0]
  expect(opts.body).toContain('/Users/me/.nodenv/versions')
  expect(opts.body).toContain('"command":"nodenv-sync"')
  expect(opts.body).not.toContain('confirmPyenv')
  expect(m.runAction).not.toHaveBeenCalled()

  fireEvent.click(button)
  await waitFor(() => expect(m.runAction).toHaveBeenCalledTimes(1))
  await m.runAction.mock.calls[0][0]()
  expect(m.api.syncVersionManager).toHaveBeenCalledWith('nodenv')
  await waitFor(() => expect(m.notify).toHaveBeenCalledWith('success', expect.stringContaining('versionSync.done')))
  expect(m.bump).toHaveBeenCalled()
  // It looks again after the sync.
  expect(m.api.versionManagers.mock.calls.length).toBeGreaterThan(1)
})

it('tells pyenv users about the shortcuts it adds', async () => {
  render(<VersionManagersCard />)
  fireEvent.click(await syncButton('pyenv'))
  await waitFor(() => expect(m.confirm).toHaveBeenCalled())
  expect(m.confirm.mock.calls[0][0].body).toContain('versionSync.confirmPyenv')
})

it('does not toast when the job failed', async () => {
  m.runAction.mockResolvedValue({ status: 'error' })
  render(<VersionManagersCard />)
  fireEvent.click(await syncButton('nodenv'))
  await waitFor(() => expect(m.runAction).toHaveBeenCalled())
  await waitFor(() => expect(m.bump).toHaveBeenCalled())
  expect(m.notify).not.toHaveBeenCalled()
})

it('disables the button when this Homebrew has no sync command', async () => {
  m.api.versionManagers.mockResolvedValue(fakeManagers.map((x) => ({ ...x, available: false })))
  render(<VersionManagersCard />)
  expect((await syncButton('nodenv')).hasAttribute('disabled')).toBe(true)
  expect(screen.getAllByText(/versionSync.noCommand/).length).toBe(2)
})

it('lists the links, marking broken ones', async () => {
  render(<VersionManagersCard />)
  await syncButton('nodenv')
  expect(screen.getAllByText(/versionSync.links:/).length).toBeGreaterThan(0)
  expect(screen.getByText('(versionSync.linkBroken)')).toBeTruthy()
})

it('says when Homebrew has no versions to link', async () => {
  m.api.versionManagers.mockResolvedValue([{ ...fakeManagers[0], kegs: [], links: [], broken: 0 }])
  render(<VersionManagersCard />)
  expect(await screen.findByText(/versionSync.noVersions/)).toBeTruthy()
})
