// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
const { brokenPackages, reinstall, bump } = vi.hoisted(() => ({
  brokenPackages: vi.fn(),
  reinstall: vi.fn(async () => 'job'),
  bump: vi.fn(),
}))
vi.mock('../lib/api', () => ({ api: { brokenPackages, reinstall } }))
vi.mock('../context/RefreshSignal', () => ({ bump }))
vi.mock('../context/JobsContext', () => ({
  useJobs: () => ({ runAction: async (action: () => Promise<string>) => void (await action()) }),
}))

import BrokenPackagesCard from './BrokenPackagesCard'

const ffmpeg = { name: 'ffmpeg', missing: ['/opt/homebrew/opt/x265/lib/libx265.215.dylib'] }
const magick = { name: 'imagemagick', missing: ['liblcms2.2.dylib (little-cms2)'] }

beforeEach(() => vi.resetAllMocks())
afterEach(cleanup)

function check(...found: object[]) {
  brokenPackages.mockResolvedValue(found)
  const view = render(<BrokenPackagesCard disabled={false} />)
  fireEvent.click(view.getByText('maintenance.brokenCheck'))
  return view
}

it('says when nothing is broken', async () => {
  const view = check()
  await view.findByText('maintenance.brokenNone')
  expect(brokenPackages).toHaveBeenCalledWith([])
})

it('reinstalls a broken package and checks it again', async () => {
  const view = check(ffmpeg, magick)
  await view.findByText(ffmpeg.missing[0])
  brokenPackages.mockResolvedValue([])
  fireEvent.click(view.getAllByText('common.reinstall')[0])
  await waitFor(() => expect(view.queryByText('ffmpeg')).toBeNull())
  expect(reinstall).toHaveBeenCalledExactlyOnceWith('ffmpeg', false)
  expect(brokenPackages).toHaveBeenLastCalledWith(['ffmpeg'])
  expect(bump).toHaveBeenCalledOnce()
  view.getByText('imagemagick') // still broken, so still listed
})

it('reinstalls them all', async () => {
  const view = check(ffmpeg, magick)
  const all = await view.findByText('maintenance.brokenReinstallAll')
  brokenPackages.mockResolvedValue([])
  fireEvent.click(all)
  await view.findByText('maintenance.brokenNone')
  expect(reinstall).toHaveBeenCalledTimes(2)
  expect(brokenPackages).toHaveBeenLastCalledWith(['ffmpeg', 'imagemagick'])
})

it('shows an error', async () => {
  brokenPackages.mockRejectedValue(new Error('no brew'))
  const view = render(<BrokenPackagesCard disabled={false} />)
  fireEvent.click(view.getByText('maintenance.brokenCheck'))
  await view.findByText('maintenance.brokenError')
})

it('waits while something else runs', () => {
  const view = render(<BrokenPackagesCard disabled={true} />)
  expect((view.getByText('maintenance.brokenCheck') as HTMLButtonElement).disabled).toBe(true)
})
