// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, string>) => [key, ...Object.values(opts ?? {})].join(':'),
  }),
}))
const m = vi.hoisted(() => ({
  active: 0,
  job: { status: 'success', lines: [{ text: 'all done' }] } as {
    status: string
    lines: { text: string }[]
    error?: string
  },
  confirm: vi.fn(),
  notify: vi.fn(),
  bump: vi.fn(),
  api: { checkCasks: vi.fn(), repairTaps: vi.fn(), runSetup: vi.fn(), resetTargets: vi.fn(), resetHomebrew: vi.fn() },
}))
vi.mock('../lib/api', () => ({ api: m.api }))
vi.mock('../context/ConfirmContext', () => ({ useConfirm: () => m.confirm }))
vi.mock('../context/RefreshSignal', () => ({ bump: m.bump }))
vi.mock('../context/JobsContext', () => ({
  useJobs: () => ({
    activeCount: m.active,
    notify: m.notify,
    runAction: async (action: () => Promise<string>) => {
      await action()
      return m.job
    },
  }),
}))
vi.mock('../context/InstalledPackagesSignal', async () => {
  const { signal } = await import('@preact/signals')
  const packages = [
    { name: 'postgresql@16', hasSetup: true },
    { name: 'jq', hasSetup: false },
    { name: 'some-cask', isCask: true, hasSetup: true },
  ]
  return { installedPackagesSignal: signal({ packages }) }
})

import RepairTab from './RepairTab'

const clean = [
  { name: 'homebrew', hasChanges: false },
  { name: 'acme/tools', hasChanges: false },
]
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })
const select = (name: string) => screen.getByLabelText<HTMLSelectElement>(name)

beforeEach(() => {
  cleanup()
  vi.resetAllMocks()
  m.active = 0
  m.job = { status: 'success', lines: [{ text: 'all done' }] }
  m.api.resetTargets.mockResolvedValue(clean)
  m.api.checkCasks.mockResolvedValue({ checked: 0, issues: [] })
  m.confirm.mockResolvedValue({ ok: true, checked: [] })
})

it('puts the repair that can delete changes last', () => {
  render(<RepairTab />)
  expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual([
    'maintenance.brokenTitle',
    'maintenance.casksTitle',
    'maintenance.repairTapsTitle',
    'maintenance.repairSetupTitle',
    'maintenance.repairResetTitle',
  ])
})

it('repairs taps and shows what Homebrew said', async () => {
  render(<RepairTab />)
  fireEvent.click(button('maintenance.repairTapsTitle'))
  await screen.findByText('all done')
  expect(m.api.repairTaps).toHaveBeenCalledOnce()
  expect(m.bump).toHaveBeenCalled()
})

it('shows the error when a repair fails without saying anything', async () => {
  m.job = { status: 'error', lines: [], error: 'exit status 1' }
  render(<RepairTab />)
  fireEvent.click(button('maintenance.repairTapsTitle'))
  await screen.findByText('exit status 1')
})

it('runs the setup of a formula that has one', async () => {
  render(<RepairTab />)
  const pick = select('maintenance.repairSetupPick')
  expect([...pick.options].map((o) => o.value)).toEqual(['', 'postgresql@16'])
  expect(button('maintenance.repairSetupTitle').disabled).toBe(true)
  fireEvent.change(pick, { target: { value: 'postgresql@16' } })
  await waitFor(() => expect(button('maintenance.repairSetupTitle').disabled).toBe(false))
  fireEvent.click(button('maintenance.repairSetupTitle'))
  await waitFor(() => expect(m.api.runSetup).toHaveBeenCalledWith('postgresql@16'))
})

it('asks before resetting everything', async () => {
  render(<RepairTab />)
  fireEvent.click(button('maintenance.confirmResetLabel'))
  await waitFor(() => expect(m.api.resetHomebrew).toHaveBeenCalledWith(['homebrew', 'acme/tools'], false))
  expect(m.confirm.mock.calls[0][0]).toMatchObject({ body: 'maintenance.confirmResetBody', checkboxes: [] })
})

it('names what would be lost, and needs a tick', async () => {
  m.api.resetTargets.mockResolvedValue([clean[0], { name: 'me/tools', hasChanges: true }])
  render(<RepairTab />)
  fireEvent.click(button('maintenance.confirmResetLabel'))
  await waitFor(() => expect(m.api.resetHomebrew).toHaveBeenCalledWith(['homebrew', 'me/tools'], true))
  const { body, checkboxes } = m.confirm.mock.calls[0][0]
  expect(body).toBe('maintenance.confirmResetLoses:me/tools')
  expect(checkboxes).toEqual([{ label: 'maintenance.confirmResetDelete', required: true }])
})

it('resets one tap, leaving out changes elsewhere', async () => {
  m.api.resetTargets.mockResolvedValue([{ name: 'homebrew', hasChanges: true }, clean[1]])
  render(<RepairTab />)
  await screen.findByText('acme/tools')
  fireEvent.change(select('maintenance.repairResetPick'), { target: { value: 'acme/tools' } })
  fireEvent.click(button('maintenance.confirmResetLabel'))
  await waitFor(() => expect(m.api.resetHomebrew).toHaveBeenCalledWith(['acme/tools'], false))
  expect(m.confirm.mock.calls[0][0].title).toBe('maintenance.confirmResetTitle:acme/tools')
})

it('resets nothing when the answer is no, or when it cannot look for changes', async () => {
  m.confirm.mockResolvedValue({ ok: false, checked: [] })
  render(<RepairTab />)
  fireEvent.click(button('maintenance.confirmResetLabel'))
  await waitFor(() => expect(m.confirm).toHaveBeenCalledOnce())
  m.api.resetTargets.mockRejectedValue('no brew')
  fireEvent.click(button('maintenance.confirmResetLabel'))
  await waitFor(() => expect(m.notify).toHaveBeenCalledWith('error', 'no brew'))
  expect(m.confirm).toHaveBeenCalledOnce()
  expect(m.api.resetHomebrew).not.toHaveBeenCalled()
})

it('waits for other jobs', () => {
  m.active = 1
  render(<RepairTab />)
  screen.getByText('maintenance.repairBusy')
  for (const b of screen.getAllByRole<HTMLButtonElement>('button')) expect(b.disabled).toBe(true)
})
