// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import { armAllHere, armIntelMac, armNotReady, armNothing, armPreview, armReady } from '../test/armMoveFixtures'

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
  api: {
    armMove: vi.fn(),
    armMoveSize: vi.fn(),
    previewArmMove: vi.fn(),
    startArmMove: vi.fn(),
  },
}))
vi.mock('../lib/api', () => ({ api: m.api }))
vi.mock('../context/JobsContext', () => ({ useJobs: () => ({ runAction: m.runAction, notify: m.notify }) }))
vi.mock('../context/ConfirmContext', () => ({ useConfirm: () => m.confirm }))
vi.mock('../context/RefreshSignal', () => ({ bump: m.bump }))
vi.mock('./AskMeadowButton', () => ({ default: () => null }))
vi.mock('./CopyCommand', () => ({
  default: ({ label, text }: { label: string; text: string }) => (
    <div data-testid="cmd">
      {label}={text}
    </div>
  ),
}))

import ArmMoveCard from './ArmMoveCard'

beforeEach(() => {
  m.api.armMove.mockResolvedValue(armReady)
  m.confirm.mockResolvedValue({ ok: true, checked: [] })
  m.runAction.mockResolvedValue({ status: 'success' })
  m.api.startArmMove.mockResolvedValue('job-1')
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

async function open() {
  fireEvent.click(await screen.findByRole('button', { name: 'armMove.plan' }))
}

it('shows nothing for an Intel Mac, no Intel Homebrew, or a failed look', async () => {
  for (const r of [armIntelMac, armNothing]) {
    m.api.armMove.mockResolvedValueOnce(r)
    const { container, unmount } = render(<ArmMoveCard />)
    await waitFor(() => expect(m.api.armMove).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 10))
    expect(container.querySelector('section')).toBeNull()
    unmount()
    m.api.armMove.mockClear()
  }
  m.api.armMove.mockRejectedValueOnce('boom')
  const { container } = render(<ArmMoveCard />)
  await new Promise((r) => setTimeout(r, 10))
  expect(container.querySelector('section')).toBeNull()
})

it('says what was found and opens and closes the steps', async () => {
  render(<ArmMoveCard />)
  expect((await screen.findByText(/armMove.detected/)).textContent).toContain('"formulae":4,"casks":2,"taps":1')
  const button = screen.getByRole('button', { name: 'armMove.plan' })
  expect(button.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(button)
  expect(screen.getByRole('button', { name: 'armMove.hide' }).getAttribute('aria-expanded')).toBe('true')
  expect(screen.getByText('armMove.step4')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'armMove.hide' }))
  expect(screen.queryByText('armMove.step4')).toBeNull()
})

it('lists the packages with their bottle state, and the commands to copy', async () => {
  render(<ArmMoveCard />)
  await open()
  expect(screen.getByText(/armMove.toInstall/)).toBeTruthy()
  expect(screen.getByText('armMove.bottle')).toBeTruthy()
  expect(screen.getByText('armMove.source')).toBeTruthy()
  expect(screen.getByText(/armMove.bottleSummary/).textContent).toContain('"bottle":1,"source":1')
  expect(screen.getByText('armMove.adoptNote')).toBeTruthy()
  const cmds = screen.getAllByTestId('cmd').map((c) => c.textContent)
  expect(cmds.some((c) => c?.includes('uninstall.sh') && c.includes('--dry-run'))).toBe(true)
  expect(cmds.some((c) => c?.includes('uninstall.sh') && !c.includes('--dry-run'))).toBe(true)
  expect(cmds.some((c) => c?.includes('eval "$(/opt/homebrew/bin/brew shellenv)"'))).toBe(true)
  expect(screen.getByText('eval "$(/usr/local/bin/brew shellenv)"')).toBeTruthy()
  expect(screen.getByText(/armMove.pathOrder/)).toBeTruthy()
})

it('installs only after the confirm, through the job queue', async () => {
  m.confirm.mockResolvedValueOnce({ ok: false, checked: [] })
  render(<ArmMoveCard />)
  await open()
  const install = screen.getByRole('button', { name: /armMove.install/ })
  fireEvent.click(install)
  await waitFor(() => expect(m.confirm).toHaveBeenCalledTimes(1))
  expect(m.confirm.mock.calls[0][0].danger).toBeUndefined()
  expect(m.confirm.mock.calls[0][0].body).toContain('"prefix":"/opt/homebrew"')
  expect(m.runAction).not.toHaveBeenCalled()

  fireEvent.click(install)
  await waitFor(() => expect(m.runAction).toHaveBeenCalledTimes(1))
  await m.runAction.mock.calls[0][0]()
  expect(m.api.startArmMove).toHaveBeenCalledTimes(1)
  expect(await screen.findByText('armMove.doneOk')).toBeTruthy()
  expect(m.bump).toHaveBeenCalled()
})

it('says when the install did not finish', async () => {
  m.runAction.mockResolvedValue({ status: 'error' })
  render(<ArmMoveCard />)
  await open()
  fireEvent.click(screen.getByRole('button', { name: /armMove.install/ }))
  expect((await screen.findByRole('alert')).textContent).toContain('armMove.doneFailed')
})

it('has no install button when mead uses the Intel Homebrew, and offers the installer', async () => {
  m.api.armMove.mockResolvedValue(armNotReady)
  render(<ArmMoveCard />)
  await open()
  expect(screen.queryByRole('button', { name: /armMove.install/ })).toBeNull()
  expect(screen.getByText(/armMove.notReadyIntel/)).toBeTruthy()
  expect(screen.getAllByTestId('cmd').some((c) => c.textContent?.includes('install.sh)'))).toBe(true)
  expect(m.api.startArmMove).not.toHaveBeenCalled()
})

it('says nothing is left when everything is here', async () => {
  m.api.armMove.mockResolvedValue(armAllHere)
  render(<ArmMoveCard />)
  await open()
  expect(screen.getByText('armMove.nothingToInstall')).toBeTruthy()
  expect(screen.queryByRole('button', { name: /armMove.install/ })).toBeNull()
})

it('shows a plan failure, skipped packages, taps and the not-ready note', async () => {
  m.api.armMove.mockResolvedValue({ ...armReady, plan: null, planError: 'brew is busy' })
  render(<ArmMoveCard />)
  await open()
  expect(screen.getByRole('alert').textContent).toContain('brew is busy')
  cleanup()
  m.api.armMove.mockResolvedValue(armReady)
  render(<ArmMoveCard />)
  await open()
  expect(screen.getByText(/armMove.skipped/)).toBeTruthy()
  expect(screen.getByText(/armMove.tapsToAdd/)).toBeTruthy()
  expect(screen.getByText(/armMove.present/)).toBeTruthy()
})

it('previews the download size and reports a failure', async () => {
  m.api.previewArmMove.mockResolvedValueOnce(armPreview)
  render(<ArmMoveCard />)
  await open()
  fireEvent.click(screen.getByRole('button', { name: 'armMove.showSize' }))
  expect((await screen.findByRole('status')).textContent).toContain('"download":"215 MB","disk":"640 MB"')
  m.api.previewArmMove.mockRejectedValueOnce('offline')
  fireEvent.click(screen.getByRole('button', { name: 'armMove.showSize' }))
  expect((await screen.findByRole('alert')).textContent).toContain('offline')
})

it('measures the old Homebrew on request only', async () => {
  m.api.armMoveSize.mockResolvedValueOnce({ bytes: 1, human: '4.2 GB' })
  render(<ArmMoveCard />)
  await open()
  expect(m.api.armMoveSize).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'armMove.measure' }))
  expect((await screen.findByText(/armMove.sizeUses/)).textContent).toContain('4.2 GB')
  m.api.armMoveSize.mockRejectedValueOnce('nope')
  fireEvent.click(screen.getByRole('button', { name: 'armMove.measure' }))
  await waitFor(() => expect(screen.queryByText(/armMove.sizeUses/)).toBeNull())
})

it('says so when the shell has nothing to change, or already has the new line', async () => {
  m.api.armMove.mockResolvedValue({
    ...armReady,
    shellRemove: [],
    shellAdd: { line: 'eval "$(/opt/homebrew/bin/brew shellenv)"', file: '~/.zprofile', present: true },
  })
  render(<ArmMoveCard />)
  await open()
  expect(screen.getByText('armMove.shellNone')).toBeTruthy()
  expect(screen.getByText('armMove.shellPresent')).toBeTruthy()
})

it('has no brew of its own', async () => {
  m.api.armMove.mockResolvedValue({ ...armReady, brew: '', pathBrew: '', terminalIntel: false })
  render(<ArmMoveCard />)
  await open()
  expect(screen.getByText('armMove.meadUsesNone')).toBeTruthy()
})
