// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: Record<string, unknown>) => (o && 'count' in o ? `${key}:${o.count}` : key),
  }),
}))
const api = vi.hoisted(() => ({ setupCheck: vi.fn(), copyText: vi.fn(), markSetupChecklistSeen: vi.fn() }))
vi.mock('../lib/api', () => ({ api }))

import SetupChecklist from './SetupChecklist'
import { setupChecklistOpenSignal, setupErrorSignal, setupReportSignal } from '../context/SetupSignal'
import { setupFine, setupTroubled } from '../test/setupFixtures'

beforeEach(() => {
  vi.resetAllMocks()
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open')
  }
  api.markSetupChecklistSeen.mockResolvedValue(undefined)
  setupChecklistOpenSignal.value = false
  setupReportSignal.value = null
  setupErrorSignal.value = null
})
afterEach(cleanup)

it('is not there until something opens it', () => {
  render(<SetupChecklist />)
  expect(screen.queryByRole('dialog', { hidden: true })).toBeNull()
})

it('lists what needs a look, in a dialog with a name', async () => {
  setupReportSignal.value = setupTroubled
  setupChecklistOpenSignal.value = true
  render(<SetupChecklist />)
  const dialog = await screen.findByRole('dialog', { name: 'setup.checklistTitle' })
  expect(dialog.hasAttribute('open')).toBe(true)
  expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(7)
})

it('closing it remembers it was shown', async () => {
  setupReportSignal.value = setupFine
  setupChecklistOpenSignal.value = true
  render(<SetupChecklist />)
  fireEvent.click(await screen.findByRole('button', { name: 'setup.close' }))
  await waitFor(() => expect(setupChecklistOpenSignal.value).toBe(false))
  expect(api.markSetupChecklistSeen).toHaveBeenCalled()
  expect(screen.queryByRole('dialog', { hidden: true })).toBeNull()
})

it('Escape closes it too', async () => {
  setupReportSignal.value = setupFine
  setupChecklistOpenSignal.value = true
  render(<SetupChecklist />)
  fireEvent(await screen.findByRole('dialog'), new Event('cancel', { cancelable: true }))
  await waitFor(() => expect(setupChecklistOpenSignal.value).toBe(false))
})

it('checks again from inside, and shows a failure', async () => {
  setupReportSignal.value = setupFine
  setupChecklistOpenSignal.value = true
  api.setupCheck.mockRejectedValue('no shell')
  render(<SetupChecklist />)
  fireEvent.click(await screen.findByRole('button', { name: 'setup.checkAgain' }))
  expect(await screen.findByText('no shell')).toBeTruthy()
})

it('says it is checking when opened before the first answer', async () => {
  let finish: (r: unknown) => void = () => {}
  api.setupCheck.mockReturnValue(new Promise((r) => (finish = r)))
  setupChecklistOpenSignal.value = true
  const { loadSetup } = await import('../context/SetupSignal')
  void loadSetup()
  render(<SetupChecklist />)
  expect(await screen.findByRole('status')).toBeTruthy()
  finish(setupFine)
  expect(await screen.findByText('setup.allFine')).toBeTruthy()
})
