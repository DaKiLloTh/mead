// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: Record<string, unknown>) => (o && 'count' in o ? `${key}:${o.count}` : key),
  }),
}))
const api = vi.hoisted(() => ({
  setupCheck: vi.fn(),
  copyText: vi.fn(),
  setupChecklistSeen: vi.fn(),
  markSetupChecklistSeen: vi.fn(),
}))
vi.mock('../lib/api', () => ({ api }))

import SetupChecks from './SetupChecks'
import { setupErrorSignal, setupReportSignal } from '../context/SetupSignal'
import { setupFine, setupNoBrew, setupTroubled } from '../test/setupFixtures'

beforeEach(() => {
  vi.resetAllMocks()
  setupReportSignal.value = null
  setupErrorSignal.value = null
})
afterEach(cleanup)

it('says nothing needs attention when all is fine, and keeps the checks in a list', async () => {
  api.setupCheck.mockResolvedValue(setupFine)
  render(<SetupChecks />)
  expect(await screen.findByText('setup.allFine')).toBeTruthy()
  expect(screen.getByText('setup.passed:8')).toBeTruthy()
  expect(screen.getByText('setup.checks.shadow.title')).toBeTruthy()
})

it('shows a card for each check that needs a look, and the fine ones below', async () => {
  api.setupCheck.mockResolvedValue({ ...setupTroubled, checks: setupTroubled.checks })
  render(<SetupChecks />)
  expect(await screen.findAllByRole('heading', { level: 3 })).toHaveLength(7)
  expect(screen.getByText('setup.passed:1')).toBeTruthy()
  expect(screen.queryByText('setup.allFine')).toBeNull()
})

it('puts a skipped check with the fine ones', async () => {
  api.setupCheck.mockResolvedValue(setupNoBrew)
  render(<SetupChecks />)
  expect(await screen.findAllByRole('heading', { level: 3 })).toHaveLength(2)
  expect(screen.getByText('setup.passed:6')).toBeTruthy()
})

it('shows a failed check as an error and keeps going', async () => {
  api.setupCheck.mockRejectedValue('no shell')
  render(<SetupChecks />)
  expect(await screen.findByText('no shell')).toBeTruthy()
  expect(screen.getByText('setup.errorTitle')).toBeTruthy()
})

it('says it is checking until the first answer, and can check again', async () => {
  let finish: (r: unknown) => void = () => {}
  api.setupCheck.mockReturnValueOnce(new Promise((r) => (finish = r)))
  render(<SetupChecks />)
  expect(screen.getByRole('status').textContent).toBe('setup.checking')
  expect((screen.getByRole('button', { name: 'setup.checking' }) as HTMLButtonElement).disabled).toBe(true)
  finish(setupFine)
  await screen.findByText('setup.allFine')
  api.setupCheck.mockResolvedValue(setupTroubled)
  fireEvent.click(screen.getByRole('button', { name: 'setup.checkAgain' }))
  await waitFor(() => expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(7))
})
