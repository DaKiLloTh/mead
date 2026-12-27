// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: Record<string, string>) => (o ? `${key} ${JSON.stringify(o)}` : key) }),
}))
const { migrateRenamed, bump, confirm } = vi.hoisted(() => ({
  migrateRenamed: vi.fn(async () => 'job'),
  bump: vi.fn(),
  confirm: vi.fn(),
}))
vi.mock('../lib/api', () => ({ api: { migrateRenamed } }))
vi.mock('../context/RefreshSignal', () => ({ bump }))
vi.mock('../context/ConfirmContext', () => ({ useConfirm: () => confirm }))
vi.mock('../context/JobsContext', () => ({
  useJobs: () => ({ runAction: async (action: () => Promise<string>) => void (await action()) }),
}))
vi.mock('./PackageIcon', () => ({ default: () => null }))

import { installedPackagesSignal } from '../context/InstalledPackagesSignal'
import type { BrewPackage } from '../lib/api'
import RenamedPackages, { renamedPackages } from './RenamedPackages'

const pkg = (name: string, over: Partial<BrewPackage> = {}) =>
  ({ name, isCask: false, installed: true, renamedFrom: '', ...over }) as BrewPackage

const certifi = pkg('certifi', { renamedFrom: 'python-certifi' })
const gcloud = pkg('gcloud-cli', { isCask: true, renamedFrom: 'google-cloud-sdk' })

beforeEach(() => {
  vi.resetAllMocks()
  confirm.mockResolvedValue({ ok: true, checked: [] })
  migrateRenamed.mockResolvedValue('job')
  installedPackagesSignal.value = { packages: [certifi, gcloud, pkg('jq')], loading: false, error: null }
})
afterEach(cleanup)

it('lists only packages that still have an old name', () => {
  expect(renamedPackages(null)).toEqual([])
  expect(renamedPackages([certifi, pkg('jq'), pkg('gone', { installed: false, renamedFrom: 'x' })])).toEqual([certifi])
})

it('shows nothing when no package is renamed', () => {
  installedPackagesSignal.value = { packages: [pkg('jq')], loading: false, error: null }
  const view = render(<RenamedPackages />)
  expect(view.container.innerHTML).toBe('')
})

it('asks first, then migrates by the old name', async () => {
  const view = render(<RenamedPackages />)
  fireEvent.click(view.getByRole('button', { name: /python-certifi/ }))
  await waitFor(() => expect(migrateRenamed).toHaveBeenCalledExactlyOnceWith('python-certifi', false))
  expect(confirm).toHaveBeenCalledOnce()
  expect(confirm.mock.calls[0][0].title).toContain('python-certifi')
  expect(bump).toHaveBeenCalledOnce()
})

it('migrates a cask as a cask', async () => {
  const view = render(<RenamedPackages />)
  fireEvent.click(view.getByRole('button', { name: /google-cloud-sdk/ }))
  await waitFor(() => expect(migrateRenamed).toHaveBeenCalledExactlyOnceWith('google-cloud-sdk', true))
})

it('does nothing when the confirm is cancelled', async () => {
  confirm.mockResolvedValue({ ok: false, checked: [] })
  const view = render(<RenamedPackages />)
  fireEvent.click(view.getByRole('button', { name: /python-certifi/ }))
  await waitFor(() => expect(confirm).toHaveBeenCalled())
  expect(migrateRenamed).not.toHaveBeenCalled()
  expect(bump).not.toHaveBeenCalled()
})
