// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key),
  }),
}))
const { findAppFiles, trashAppFiles, confirm, notify } = vi.hoisted(() => ({
  findAppFiles: vi.fn(),
  trashAppFiles: vi.fn(),
  confirm: vi.fn(),
  notify: vi.fn(),
}))
vi.mock('../lib/api', () => ({ api: { findAppFiles, trashAppFiles } }))
vi.mock('../context/ConfirmContext', () => ({ useConfirm: () => confirm }))
vi.mock('../context/JobsContext', () => ({ useJobs: () => ({ notify }) }))

import AppFilesPanel, { shortPath } from './AppFilesPanel'

const support = {
  path: '/Users/me/Library/Application Support/Demo',
  sizeBytes: 400_000_000,
  sizeHuman: '400 MB',
  needsAdmin: false,
}
const cache = {
  path: '/Users/me/Library/Caches/com.demo',
  sizeBytes: 50_000_000,
  sizeHuman: '50 MB',
  needsAdmin: false,
}
const daemon = { path: '/Library/LaunchDaemons/com.demo.plist', sizeBytes: 1000, sizeHuman: '1 KB', needsAdmin: true }

beforeEach(() => vi.resetAllMocks())
afterEach(cleanup)

async function find(...files: object[]) {
  findAppFiles.mockResolvedValue(files)
  const view = render(<AppFilesPanel cask="demo" />)
  fireEvent.click(view.getByText('packageDetail.appFilesFind'))
  await waitFor(() => expect(findAppFiles).toHaveBeenCalledWith('demo'))
  return view
}

const box = (view: ReturnType<typeof render>, path: string) => view.getByLabelText(path) as HTMLInputElement

it('chooses the files in the home folder, and never the ones that need an admin', async () => {
  const view = await find(support, cache, daemon)
  await view.findByText('packageDetail.appFilesTrashSize:{"size":"450 MB"}')
  expect(box(view, support.path).checked).toBe(true)
  expect(box(view, daemon.path).checked).toBe(false)
  expect(box(view, daemon.path).disabled).toBe(true)
  view.getByText('packageDetail.appFilesAdmin')
  view.getByText('~/Library/Application Support/Demo')
  view.getByText('400 MB')

  fireEvent.click(box(view, support.path))
  view.getByText('packageDetail.appFilesTrashSize:{"size":"50 MB"}')
})

it('moves the chosen files to the Trash after asking, then looks again', async () => {
  const view = await find(support, cache)
  fireEvent.click(await view.findByLabelText(cache.path))
  confirm.mockResolvedValue({ ok: true, checked: [] })
  trashAppFiles.mockResolvedValue(undefined)
  findAppFiles.mockResolvedValue([cache])
  fireEvent.click(view.getByText(/appFilesTrashSize/))
  await waitFor(() => expect(trashAppFiles).toHaveBeenCalledWith('demo', [support.path]))
  expect(confirm.mock.lastCall![0]).toMatchObject({ body: support.path })
  expect(notify).toHaveBeenCalledWith('success', 'packageDetail.appFilesTrashed')
  await waitFor(() => expect(view.queryByLabelText(support.path)).toBeNull())
})

it('does nothing if you cancel', async () => {
  const view = await find(support)
  confirm.mockResolvedValue({ ok: false, checked: [] })
  fireEvent.click(await view.findByText(/appFilesTrashSize/))
  await waitFor(() => expect(confirm).toHaveBeenCalled())
  expect(trashAppFiles).not.toHaveBeenCalled()
})

it('reports a failure to move them', async () => {
  const view = await find(support)
  confirm.mockResolvedValue({ ok: true, checked: [] })
  trashAppFiles.mockRejectedValue(new Error('locked'))
  fireEvent.click(await view.findByText(/appFilesTrashSize/))
  await waitFor(() => expect(notify).toHaveBeenCalledWith('error', 'Error: locked'))
})

it('says when there is nothing', async () => {
  const view = await find()
  await view.findByText('packageDetail.appFilesNone')
  expect(view.queryByText(/appFilesTrashSize/)).toBeNull()
})

it("shows Homebrew's error", async () => {
  findAppFiles.mockRejectedValue(new Error('Full Disk Access'))
  const view = render(<AppFilesPanel cask="demo" />)
  fireEvent.click(view.getByText('packageDetail.appFilesFind'))
  await view.findByText('packageDetail.appFilesError')
})

it('writes home folder paths from ~', () => {
  expect(shortPath('/Users/me/Library/Caches/x')).toBe('~/Library/Caches/x')
  expect(shortPath('/Library/LaunchDaemons/x.plist')).toBe('/Library/LaunchDaemons/x.plist')
})
