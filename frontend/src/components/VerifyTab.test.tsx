// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key),
  }),
}))
const { verifyPackages, reinstall, bump } = vi.hoisted(() => ({
  verifyPackages: vi.fn(),
  reinstall: vi.fn(async () => 'job'),
  bump: vi.fn(),
}))
vi.mock('../lib/api', () => ({ api: { verifyPackages, reinstall } }))
vi.mock('../context/RefreshSignal', () => ({ bump }))
vi.mock('../context/JobsContext', () => ({
  useJobs: () => ({ runAction: async (action: () => Promise<string>) => void (await action()) }),
}))

import VerifyTab from './VerifyTab'

const ok = { name: 'jq', version: '1.8', status: 'verified' }
const bad = { name: 'bad', version: '1.0', status: 'failed', reason: 'does not match' }

beforeEach(() => vi.resetAllMocks())
afterEach(cleanup)

async function verifyWith(...results: object[]) {
  verifyPackages.mockResolvedValue(results)
  const view = render(<VerifyTab />)
  fireEvent.click(view.getByText('security.verifyButton'))
  await waitFor(() => expect(verifyPackages).toHaveBeenCalled())
  return view
}

it('says when everything checks out', async () => {
  const view = await verifyWith(ok, { name: 'tf', version: '1', status: 'otherTap' })
  await view.findByText('security.verifyAllGood')
  view.getByText('security.verifySummary:{"verified":1,"total":1}')
  view.getByText('security.verifyOtherTap:{"names":"tf"}')
  expect(view.queryByText('security.verifyReinstallAll')).toBeNull()
})

it('lists failures and reinstalls them, then checks again', async () => {
  const view = await verifyWith(ok, bad)
  await view.findByText('does not match')
  expect(view.queryByText('security.verifyAllGood')).toBeNull()
  verifyPackages.mockResolvedValue([ok, { ...bad, status: 'verified' }])
  fireEvent.click(view.getByText('common.reinstall'))
  await view.findByText('security.verifyAllGood')
  expect(reinstall).toHaveBeenCalledExactlyOnceWith('bad', false)
  expect(bump).toHaveBeenCalledOnce()
  expect(verifyPackages).toHaveBeenCalledTimes(2)
})

it('reinstalls every failure at once', async () => {
  const view = await verifyWith(bad, { ...bad, name: 'worse' })
  fireEvent.click(await view.findByText('security.verifyReinstallAll'))
  await waitFor(() => expect(reinstall).toHaveBeenCalledTimes(2))
  expect(reinstall).toHaveBeenLastCalledWith('worse', false)
})

it("doesn't call it a pass when Homebrew couldn't be reached", async () => {
  const view = await verifyWith(ok, { name: 'x', version: '1', status: 'unreachable' })
  await view.findByText('security.verifyUnreachable:{"names":"x"}')
  expect(view.queryByText('security.verifyAllGood')).toBeNull()
})

it('lists what had nothing to check', async () => {
  const view = await verifyWith({ name: 'src', version: '1', status: 'unchecked' })
  await view.findByText('security.verifyUnchecked:{"names":"src"}')
  expect(view.queryByText('security.verifyAllGood')).toBeNull()
})

it('shows an error', async () => {
  verifyPackages.mockRejectedValue(new Error('no brew'))
  const view = render(<VerifyTab />)
  fireEvent.click(view.getByText('security.verifyButton'))
  await view.findByText('security.verifyErrorTitle')
})
