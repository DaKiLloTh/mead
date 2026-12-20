// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  setTitle: vi.fn(async () => {}),
  close: vi.fn(async () => {}),
  getInfo: vi.fn(),
  openPackageWindow: vi.fn(async () => {}),
}))
vi.mock('@wailsio/runtime', () => ({
  Browser: {},
  Events: { On: () => () => {}, Emit: async () => false },
  Window: { SetTitle: m.setTitle, Close: m.close, Name: async () => 'x' },
}))
vi.mock('react-i18next', () => ({ Trans: () => null, useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('../views/Settings', () => ({ default: () => <p>the settings</p> }))
vi.mock('./PackageIcon', () => ({ default: () => null }))
vi.mock('../lib/api', async (original) => {
  const never = () => new Promise(() => {})
  const known: Record<string, unknown> = { getInfo: m.getInfo, openPackageWindow: m.openPackageWindow }
  return {
    ...(await original<typeof import('../lib/api')>()),
    api: new Proxy({}, { get: (_, name: string) => known[name] ?? never }),
  }
})

import { refreshHere } from '../context/RefreshSignal'
import PackageDetailModal from './PackageDetailModal'
import SmallWindow from './SmallWindow'

beforeEach(() => {
  vi.clearAllMocks()
  m.getInfo.mockResolvedValue({ name: 'wget', fullName: 'wget', isCask: false, dependencies: [], linked: true })
})
afterEach(cleanup)

it('shows Settings under its own title', async () => {
  render(<SmallWindow view={{ kind: 'settings' }} />)
  expect(screen.getByText('the settings')).toBeTruthy()
  await vi.waitFor(() => expect(m.setTitle).toHaveBeenCalledWith('app.viewTitles.settings'))
})

it('shows a package with no dialog round it, and reloads it when something changes', async () => {
  const { container } = render(<SmallWindow view={{ kind: 'package', name: 'wget', isCask: false }} />)
  expect(await screen.findByText('wget')).toBeTruthy()
  expect(container.querySelector('.modal-open')).toBeNull()
  expect(screen.queryByLabelText('packageDetail.closeAriaLabel')).toBeNull()
  await vi.waitFor(() => expect(m.setTitle).toHaveBeenCalledWith('wget'))
  expect(m.getInfo).toHaveBeenCalledOnce()
  act(() => refreshHere())
  await vi.waitFor(() => expect(m.getInfo).toHaveBeenCalledTimes(2))
})

it('moves a package from the dialog to its own window', async () => {
  const onClose = vi.fn()
  render(<PackageDetailModal target={{ name: 'wget', isCask: false }} onClose={onClose} />)
  fireEvent.click(await screen.findByLabelText('menu.openInNewWindow'))
  expect(m.openPackageWindow).toHaveBeenCalledWith('wget', false)
  await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce())
})
