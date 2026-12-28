// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
const m = vi.hoisted(() => ({
  api: {
    getUserData: vi.fn(),
    clearHistory: vi.fn(),
    coreTapped: vi.fn(),
    installVersion: vi.fn(),
    tapCore: vi.fn(),
    untapCore: vi.fn(),
  },
  confirm: vi.fn(),
  notify: vi.fn(),
  bump: vi.fn(),
}))
vi.mock('../lib/api', () => ({ api: m.api }))
vi.mock('../context/ConfirmContext', () => ({ useConfirm: () => m.confirm }))
vi.mock('../context/RefreshSignal', () => ({ bump: m.bump }))
vi.mock('../context/JobsContext', () => ({
  useJobs: () => ({
    notify: m.notify,
    runAction: async (action: () => Promise<string>) => {
      await action()
      return { status: 'success' }
    },
  }),
}))

import History from './History'

const entry = {
  time: '2026-12-01T10:00:00Z',
  action: 'upgrade',
  name: 'jq',
  isCask: false,
  success: true,
  from: '1.7',
  to: '1.8',
}

beforeEach(() => {
  vi.resetAllMocks()
  m.api.coreTapped.mockResolvedValue(true)
  m.api.installVersion.mockResolvedValue('install')
  m.confirm.mockResolvedValue({ ok: true, checked: [] })
})
afterEach(cleanup)

it('installs the version it came from, after a confirm', async () => {
  m.api.getUserData.mockResolvedValue({ history: [entry] })
  const view = render(<History />)
  fireEvent.click(await view.findByText('history.previousButton'))
  await waitFor(() => expect(m.api.installVersion).toHaveBeenCalledWith('jq', '1.7'))
  expect(m.confirm).toHaveBeenCalled()
})

it('installs nothing if it is cancelled', async () => {
  m.api.getUserData.mockResolvedValue({ history: [entry] })
  m.confirm.mockResolvedValue({ ok: false, checked: [] })
  const view = render(<History />)
  fireEvent.click(await view.findByText('history.previousButton'))
  await waitFor(() => expect(m.confirm).toHaveBeenCalled())
  expect(m.api.installVersion).not.toHaveBeenCalled()
})

it('says plainly that casks have no previous version, and offers no button for them', async () => {
  m.api.getUserData.mockResolvedValue({ history: [{ ...entry, name: 'firefox', isCask: true, from: '', to: '' }] })
  const view = render(<History />)
  await view.findByText('history.previousCaskNote')
  expect(view.queryByText('history.previousButton')).toBeNull()
})

it('leaves loading and shows the error with a retry when the history cannot be read', async () => {
  m.api.getUserData.mockRejectedValueOnce(new Error('disk gone'))
  const { findByText, queryByText, getByText } = render(<History />)
  expect(await findByText(/disk gone/)).toBeTruthy()
  expect(queryByText('common.loading')).toBeNull()
  m.api.getUserData.mockResolvedValue({ history: [] })
  fireEvent.click(getByText('common.tryAgain'))
  expect(await findByText('history.noActivity')).toBeTruthy()
})

it('says a queued job never ran when mead quit while it waited', async () => {
  m.api.getUserData.mockResolvedValue({
    history: [
      {
        time: '2026-12-01T10:00:00Z',
        action: 'skipped',
        name: 'Install wget',
        isCask: false,
        success: false,
        note: 'quit',
      },
    ],
  })
  const { findByText, container } = render(<History />)
  await findByText('history.noteQuit')
  expect(container.textContent).toContain('Install wget')
})
