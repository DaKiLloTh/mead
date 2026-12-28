// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      [key, ...Object.values(opts ?? {}).map(String)].filter(Boolean).join(' | '),
  }),
}))
const m = vi.hoisted(() => ({
  confirm: vi.fn(),
  notify: vi.fn(),
  bump: vi.fn(),
  api: {
    findDuplicates: vi.fn(),
    trashDuplicateApp: vi.fn(),
    uninstall: vi.fn(),
    uninstallElevated: vi.fn(),
    runningApps: vi.fn(),
    quitApps: vi.fn(),
  },
}))
vi.mock('../lib/api', () => ({ api: m.api }))
vi.mock('./PackageIcon', () => ({ default: () => null }))
vi.mock('../context/ConfirmContext', () => ({ useConfirm: () => m.confirm }))
vi.mock('../context/RefreshSignal', async () => {
  const { signal } = await import('@preact/signals')
  return { bump: m.bump, refreshSignal: signal(0) }
})
vi.mock('../context/JobsContext', () => ({
  useJobs: () => ({
    notify: m.notify,
    runAction: async (action: () => Promise<string>) => {
      await action()
      return { status: 'success', lines: [] }
    },
  }),
}))

import DuplicatesTab from './DuplicatesTab'
import { duplicatesSignal } from '../context/DuplicatesSignal'
import type { DuplicateGroup, DuplicateItem } from '../lib/api'

const item = (over: Partial<DuplicateItem>): DuplicateItem => ({
  kind: 'formula',
  name: 'x',
  fullName: 'x',
  tap: 'homebrew/core',
  version: '1.0',
  path: '',
  sizeBytes: 1_000_000,
  size: '',
  linked: false,
  neededBy: [],
  appStore: false,
  removable: true,
  ...over,
})

const dockerGroup: DuplicateGroup = {
  id: 'formula-and-cask:docker',
  kind: 'formula-and-cask',
  name: 'docker',
  commands: ['docker'],
  judged: true,
  sizeBytes: 3_000_000,
  items: [
    item({ name: 'docker', fullName: 'docker', sizeBytes: 1_000_000 }),
    item({
      kind: 'cask',
      name: 'docker-desktop',
      fullName: 'Docker Desktop',
      tap: 'homebrew/cask',
      sizeBytes: 2_000_000,
    }),
  ],
}
const firefoxGroup: DuplicateGroup = {
  id: 'manual-copy:firefox:Firefox.app',
  kind: 'manual-copy',
  name: 'Firefox',
  commands: [],
  judged: true,
  sizeBytes: 5,
  items: [
    item({ kind: 'cask', name: 'firefox', fullName: 'Firefox', path: '/Applications/Firefox.app' }),
    item({
      kind: 'app',
      name: 'Firefox.app',
      fullName: 'Firefox.app',
      path: '/Users/me/Applications/Firefox.app',
      appStore: true,
    }),
  ],
}
const stuckGroup: DuplicateGroup = {
  id: 'versioned-linked:node',
  kind: 'versioned-linked',
  name: 'node',
  commands: [],
  judged: false,
  sizeBytes: 1,
  items: [
    item({ name: 'node', neededBy: ['gh'], removable: false, linked: true }),
    item({ name: 'node@22', neededBy: ['neovim'], removable: false, linked: true }),
  ],
}

const keepButtons = () => screen.queryAllByRole<HTMLButtonElement>('button', { name: /^duplicates.keep: / })

beforeEach(() => {
  cleanup()
  vi.resetAllMocks()
  duplicatesSignal.value = { groups: null, scanning: false, error: null }
  m.api.findDuplicates.mockResolvedValue([])
  m.api.runningApps.mockResolvedValue([])
  m.api.quitApps.mockResolvedValue({ asked: [], stillOpen: [] })
  m.api.uninstall.mockResolvedValue('job')
  m.api.trashDuplicateApp.mockResolvedValue(undefined)
  m.confirm.mockResolvedValue({ ok: true, checked: [] })
})

it('scans when it opens and says when nothing is installed twice', async () => {
  render(<DuplicatesTab />)
  expect(screen.getByText('duplicates.scanning')).toBeTruthy()
  await screen.findByText('duplicates.none')
  expect(m.api.findDuplicates).toHaveBeenCalledOnce()
  expect(screen.queryByRole('status')).toBeNull()
})

it('lists each group with why it is a duplicate and what each copy costs', async () => {
  m.api.findDuplicates.mockResolvedValue([dockerGroup, firefoxGroup])
  render(<DuplicatesTab />)
  await screen.findByRole('heading', { name: 'docker' })
  expect(screen.getByRole('status').textContent).toBe('duplicates.found | 2')
  expect(screen.getByText('duplicates.reasonCommand | docker | docker')).toBeTruthy()
  expect(screen.getByText(/duplicates.reasonManualCopy \| Firefox \| \/Users\/me\/Applications/)).toBeTruthy()
  const rows = screen.getAllByRole('row').map((r) => r.textContent ?? '')
  expect(rows.some((r) => r.includes('docker-desktop') && r.includes('2.0 MB'))).toBe(true)
  expect(screen.getByText('duplicates.appStore')).toBeTruthy()
  expect(keepButtons()).toHaveLength(4)
})

it('shows a group mead cannot judge with no action, and says who needs the copies', async () => {
  m.api.findDuplicates.mockResolvedValue([stuckGroup])
  render(<DuplicatesTab />)
  await screen.findByRole('heading', { name: 'node' })
  expect(keepButtons()).toHaveLength(0)
  expect(screen.getByText('duplicates.cantJudge')).toBeTruthy()
  expect(screen.getByText('duplicates.neededBy | gh')).toBeTruthy()
})

it('only offers to keep a copy when the others can be removed', async () => {
  const half: DuplicateGroup = {
    ...dockerGroup,
    items: [{ ...dockerGroup.items[0], removable: false }, dockerGroup.items[1]],
  }
  m.api.findDuplicates.mockResolvedValue([half])
  render(<DuplicatesTab />)
  await screen.findByRole('heading', { name: 'docker' })
  const [keepFormula, keepCask] = keepButtons()
  expect(keepFormula.disabled).toBe(false)
  expect(keepCask.disabled).toBe(true)
  expect(keepCask.title).toBe('duplicates.keepBlocked')
})

it('names what goes before removing the other copies, and uninstalls them as jobs', async () => {
  m.api.findDuplicates.mockResolvedValue([dockerGroup])
  render(<DuplicatesTab />)
  await screen.findByRole('heading', { name: 'docker' })
  fireEvent.click(keepButtons()[0])
  await waitFor(() => expect(m.api.uninstall).toHaveBeenCalledWith('docker-desktop', true, false, undefined))
  const asked = m.confirm.mock.calls[0][0]
  expect(asked.title).toBe('duplicates.confirmTitle | docker')
  expect(asked.body).toContain('docker-desktop  (duplicates.kind_cask, 2.0 MB)')
  expect(asked.danger).toBe(true)
  expect(m.api.trashDuplicateApp).not.toHaveBeenCalled()
  await waitFor(() => expect(m.bump).toHaveBeenCalled())
})

it('does nothing when the confirm is cancelled', async () => {
  m.api.findDuplicates.mockResolvedValue([dockerGroup])
  m.confirm.mockResolvedValue({ ok: false, checked: [] })
  render(<DuplicatesTab />)
  await screen.findByRole('heading', { name: 'docker' })
  fireEvent.click(keepButtons()[1])
  await waitFor(() => expect(m.confirm).toHaveBeenCalled())
  expect(m.api.uninstall).not.toHaveBeenCalled()
  expect(m.bump).not.toHaveBeenCalled()
})

it('moves an app copy to the Trash, after saying so', async () => {
  m.api.findDuplicates.mockResolvedValue([firefoxGroup])
  render(<DuplicatesTab />)
  await screen.findByRole('heading', { name: 'Firefox' })
  fireEvent.click(keepButtons()[0])
  await waitFor(() => expect(m.api.trashDuplicateApp).toHaveBeenCalledWith('/Users/me/Applications/Firefox.app'))
  expect(m.confirm.mock.calls[0][0].body).toContain('duplicates.confirmTrash')
  expect(m.api.uninstall).not.toHaveBeenCalled()
})

it('reports an app copy that could not be moved, and carries on', async () => {
  m.api.findDuplicates.mockResolvedValue([firefoxGroup])
  m.api.trashDuplicateApp.mockRejectedValue(new Error('not allowed'))
  render(<DuplicatesTab />)
  await screen.findByRole('heading', { name: 'Firefox' })
  fireEvent.click(keepButtons()[0])
  await waitFor(() => expect(m.notify).toHaveBeenCalledWith('error', 'Error: not allowed'))
  await waitFor(() => expect(m.bump).toHaveBeenCalled())
})

it('lists an open app of a cask that goes, and quits it first when asked', async () => {
  const open = { cask: 'docker-desktop', name: 'Docker', path: '/Applications/Docker.app', bundleId: '' }
  m.api.findDuplicates.mockResolvedValue([dockerGroup])
  m.api.runningApps.mockResolvedValue([open])
  m.confirm.mockResolvedValue({ ok: true, checked: [], quit: true })
  render(<DuplicatesTab />)
  await screen.findByRole('heading', { name: 'docker' })
  fireEvent.click(keepButtons()[0])
  await waitFor(() => expect(m.api.uninstall).toHaveBeenCalled())
  expect(m.api.runningApps).toHaveBeenCalledWith(['docker-desktop'])
  expect(m.confirm.mock.calls[0][0].apps).toEqual([open])
  expect(m.api.quitApps).toHaveBeenCalledWith(['docker-desktop'])
})

it('shows a scan that failed, with a way to try again', async () => {
  m.api.findDuplicates.mockRejectedValueOnce(new Error('brew is busy'))
  render(<DuplicatesTab />)
  expect(await screen.findByText(/brew is busy/)).toBeTruthy()
  m.api.findDuplicates.mockResolvedValue([])
  fireEvent.click(screen.getByRole('button', { name: /retry|common/i }))
  await screen.findByText('duplicates.none')
})

it('scans again from the button', async () => {
  render(<DuplicatesTab />)
  await screen.findByText('duplicates.none')
  fireEvent.click(screen.getByRole('button', { name: /duplicates.scan/ }))
  await waitFor(() => expect(m.api.findDuplicates).toHaveBeenCalledTimes(2))
})
