// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
const { api } = vi.hoisted(() => ({ api: { outdated: vi.fn(), upgradeAll: vi.fn() } }))
vi.mock('../lib/api', () => ({ api }))
vi.mock('../components/PackageDetailModal', () => ({ default: () => null }))
vi.mock('../components/UpgradePreview', () => ({
  default: (p: { greedy: boolean; onClose: () => void; onUpgrade: () => void }) => (
    <div role="dialog">
      greedy:{String(p.greedy)}
      <button onClick={p.onClose}>close preview</button>
      <button onClick={p.onUpgrade}>go ahead</button>
    </div>
  ),
}))
vi.mock('../context/JobsContext', () => ({
  useJobs: () => ({ runAction: async (action: () => Promise<string>) => void (await action()) }),
}))
vi.mock('../context/UserDataContext', () => ({ useUserData: () => ({ snoozedUntil: () => null }) }))
vi.mock('../context/RefreshSignal', async () => {
  const { signal } = await import('@preact/signals')
  return { bump: vi.fn(), refreshSignal: signal(0) }
})
vi.mock('../context/OutdatedSignal', async () => {
  const { signal } = await import('@preact/signals')
  const node = { name: 'node', isCask: false, installedVersions: ['1'], currentVersion: '2', pinned: false }
  const outdatedSignal = signal({ items: [node], loading: false, error: null })
  return { outdatedSignal, useOutdated: () => outdatedSignal.value }
})

import Updates from './Updates'

beforeEach(() => {
  cleanup()
  vi.resetAllMocks()
  api.outdated.mockResolvedValue([])
})

it('previews before upgrading, and can be closed', async () => {
  render(<Updates />)
  fireEvent.click(screen.getByText('updates.preview'))
  expect((await screen.findByRole('dialog')).textContent).toContain('greedy:false')
  fireEvent.click(screen.getByText('close preview'))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(api.upgradeAll).not.toHaveBeenCalled()

  fireEvent.click(screen.getByText('updates.preview'))
  fireEvent.click(await screen.findByText('go ahead'))
  await waitFor(() => expect(api.upgradeAll).toHaveBeenCalledExactlyOnceWith(false))
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('upgrades straight away from Upgrade all', async () => {
  render(<Updates />)
  fireEvent.click(screen.getByText('common.upgradeAll'))
  await waitFor(() => expect(api.upgradeAll).toHaveBeenCalledOnce())
  expect(screen.queryByRole('dialog')).toBeNull()
})
