// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
const m = vi.hoisted(() => ({
  api: { coreTapped: vi.fn(), tapCore: vi.fn(), untapCore: vi.fn(), installVersion: vi.fn() },
  confirm: vi.fn(),
  notify: vi.fn(),
  bump: vi.fn(),
  ran: [] as string[],
  status: {} as Record<string, string>,
}))
vi.mock('../lib/api', () => ({ api: m.api }))
vi.mock('../context/ConfirmContext', () => ({ useConfirm: () => m.confirm }))
vi.mock('../context/RefreshSignal', () => ({ bump: m.bump }))
vi.mock('../context/JobsContext', () => ({
  useJobs: () => ({
    notify: m.notify,
    runAction: async (action: () => Promise<string>) => {
      const id = await action()
      m.ran.push(id)
      return { status: m.status[id] ?? 'success' }
    },
  }),
}))

import OlderVersionPanel, { looksLikeVersion } from './OlderVersionPanel'

beforeEach(() => {
  vi.resetAllMocks()
  m.ran = []
  m.status = {}
  m.api.tapCore.mockResolvedValue('tap')
  m.api.untapCore.mockResolvedValue('untap')
  m.api.installVersion.mockResolvedValue('install')
  m.confirm.mockResolvedValue({ ok: true, checked: [] })
})
afterEach(cleanup)

function installVersion(version: string) {
  const view = render(<OlderVersionPanel name="jq" current="1.8.2" />)
  fireEvent.input(view.getByLabelText('packageDetail.olderVersionLabel'), { target: { value: version } })
  fireEvent.click(view.getByText('packageDetail.olderInstall'))
  return view
}

it('fetches the history, installs, then removes the history again', async () => {
  m.api.coreTapped.mockResolvedValue(false)
  installVersion(' 1.7.1 ')
  await waitFor(() => expect(m.ran).toEqual(['tap', 'install', 'untap']))
  expect(m.api.installVersion).toHaveBeenCalledWith('jq', '1.7.1')
  expect(m.confirm.mock.lastCall![0].body).toContain('packageDetail.olderConfirmHistory')
  expect(m.notify).toHaveBeenCalledWith('success', 'packageDetail.olderInstalled')
  expect(m.bump).toHaveBeenCalled()
})

it('leaves a history that was already there', async () => {
  m.api.coreTapped.mockResolvedValue(true)
  installVersion('1.7.1')
  await waitFor(() => expect(m.ran).toEqual(['install']))
  expect(m.confirm.mock.lastCall![0].body).not.toContain('olderConfirmHistory')
})

it('still removes the history when the install fails', async () => {
  m.api.coreTapped.mockResolvedValue(false)
  m.status.install = 'error'
  installVersion('0.1')
  await waitFor(() => expect(m.ran).toEqual(['tap', 'install', 'untap']))
  expect(m.notify).not.toHaveBeenCalledWith('success', expect.anything())
})

it("stops if the history couldn't be fetched", async () => {
  m.api.coreTapped.mockResolvedValue(false)
  m.status.tap = 'error'
  installVersion('1.7')
  await waitFor(() => expect(m.ran).toEqual(['tap']))
  expect(m.api.installVersion).not.toHaveBeenCalled()
})

it('does nothing if you cancel', async () => {
  m.api.coreTapped.mockResolvedValue(false)
  m.confirm.mockResolvedValue({ ok: false, checked: [] })
  installVersion('1.7')
  await waitFor(() => expect(m.confirm).toHaveBeenCalled())
  expect(m.ran).toEqual([])
})

it('reports an error', async () => {
  m.api.coreTapped.mockRejectedValue(new Error('no brew'))
  installVersion('1.7')
  await waitFor(() => expect(m.notify).toHaveBeenCalledWith('error', 'Error: no brew'))
})

it('only offers to install something that looks like a version', () => {
  const view = render(<OlderVersionPanel name="jq" current="1.8.2" />)
  const button = view.getByText('packageDetail.olderInstall').closest('button')!
  expect(button.disabled).toBe(true)
  fireEvent.input(view.getByLabelText('packageDetail.olderVersionLabel'), { target: { value: '../1' } })
  expect(button.disabled).toBe(true)
  expect(looksLikeVersion('1.7.1_2')).toBe(true)
  expect(looksLikeVersion('-1')).toBe(false)
  expect(looksLikeVersion('1..2')).toBe(false)
})
