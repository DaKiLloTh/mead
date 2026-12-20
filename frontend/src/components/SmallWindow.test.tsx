// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  setTitle: vi.fn(async () => {}),
  close: vi.fn(async () => {}),
  getInfo: vi.fn(),
  getUserData: vi.fn(() => new Promise<unknown>(() => {})),
  setNote: vi.fn(async () => {}),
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
  const known: Record<string, unknown> = {
    getInfo: m.getInfo,
    getUserData: m.getUserData,
    setNote: m.setNote,
    openPackageWindow: m.openPackageWindow,
  }
  return {
    ...(await original<typeof import('../lib/api')>()),
    api: new Proxy({}, { get: (_, name: string) => known[name] ?? never }),
  }
})

import { loadUserData, userDataSignal } from '../context/UserDataContext'
import { refreshHere } from '../context/RefreshSignal'
import { pkgKey } from '../lib/api'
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

it('keeps a saved note that loads after the window opens', async () => {
  const saved = (note: string) => ({ notes: { [pkgKey('wget', false)]: note } })
  userDataSignal.value = null
  render(<SmallWindow view={{ kind: 'package', name: 'wget', isCask: false }} />)
  const box = (await screen.findByPlaceholderText('packageDetail.notePlaceholder')) as HTMLTextAreaElement
  expect(box.value).toBe('')

  // Clicking in and out before it has loaded doesn't erase it.
  fireEvent.blur(box)
  expect(m.setNote).not.toHaveBeenCalled()
  m.getUserData.mockResolvedValue(saved('for work'))
  await act(() => loadUserData())
  expect(box.value).toBe('for work')

  fireEvent.input(box, { target: { value: 'for home' } })
  m.getUserData.mockResolvedValue(saved('for home'))
  fireEvent.blur(box)
  await vi.waitFor(() => expect(m.setNote).toHaveBeenCalledExactlyOnceWith('wget', false, 'for home'))
  await vi.waitFor(() => expect(userDataSignal.value).toEqual(saved('for home')))

  // Then a change from another window shows up.
  m.getUserData.mockResolvedValue(saved('from elsewhere'))
  await act(() => loadUserData())
  await vi.waitFor(() => expect(box.value).toBe('from elsewhere'))
})
