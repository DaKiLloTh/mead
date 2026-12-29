// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => [key, ...Object.values(opts ?? {})].join(':'),
  }),
}))
const m = vi.hoisted(() => ({
  api: {
    checkCasks: vi.fn(),
    removeCaskEntry: vi.fn(),
    reinstall: vi.fn(),
    uninstall: vi.fn(),
    setCaskSkipped: vi.fn(),
  },
  confirm: vi.fn(),
  bump: vi.fn(),
}))
vi.mock('../lib/api', () => ({ api: m.api }))
vi.mock('../context/ConfirmContext', () => ({ useConfirm: () => m.confirm }))
vi.mock('../context/RefreshSignal', () => ({ bump: m.bump }))
vi.mock('../context/JobsContext', () => ({
  useJobs: () => ({ runAction: async (action: () => Promise<string>) => void (await action()) }),
}))

import BrokenCasksCard from './BrokenCasksCard'

const issue = (name: string, over = {}) => ({
  name,
  kind: 'missing-app',
  version: '1.0',
  missing: [`/Applications/${name}.app`],
  folder: '/Applications',
  uninstallSteps: [],
  skipped: false,
  ...over,
})
const result = (...issues: object[]) => ({ checked: 9, issues })

beforeEach(() => {
  cleanup()
  vi.resetAllMocks()
  m.confirm.mockResolvedValue({ ok: true, checked: [false] })
  m.api.reinstall.mockResolvedValue('job')
  m.api.removeCaskEntry.mockResolvedValue('job')
  m.api.uninstall.mockResolvedValue('job')
  m.api.setCaskSkipped.mockResolvedValue(undefined)
})
afterEach(cleanup)

const show = async (...issues: object[]) => {
  m.api.checkCasks.mockResolvedValue(result(...issues))
  const view = render(<BrokenCasksCard disabled={false} />)
  await waitFor(() => expect(m.api.checkCasks).toHaveBeenCalled())
  return view
}

it('checks as soon as it is shown, and says when every cask matches', async () => {
  const view = await show()
  await view.findByText('maintenance.casksNone:9')
})

it('lists a cask whose app is gone, with where it looked and the path', async () => {
  const view = await show(issue('firefox'))
  await view.findByText('maintenance.casksMissingApp:/Applications')
  view.getByText('/Applications/firefox.app')
})

it('words each kind of problem', async () => {
  const view = await show(
    issue('a', { kind: 'missing-pkg', missing: ['com.a.pkg'] }),
    issue('b', { kind: 'incomplete', missing: [] }),
    issue('c', { kind: 'version-differs', missing: [], onDisk: '2', expected: '1' })
  )
  await view.findByText('maintenance.casksMissingPkg')
  view.getByText('maintenance.casksIncomplete')
  view.getByText('maintenance.casksVersion:2:1')
  // A different version is only shown: removing the entry isn't offered for it.
  expect(view.getAllByText('maintenance.casksRemove')).toHaveLength(2)
})

const renamed = (over = {}) =>
  issue('alfred', {
    kind: 'renamed',
    missing: ['/Applications/Alfred 5.app'],
    renamedTo: '/Applications/Alfred 6.app',
    onDisk: '6.0',
    canRemoveEntry: true,
    caskMatches: false,
    ...over,
  })

it('offers an app that updated itself to a new name three equal choices, each with one line', async () => {
  const view = await show(renamed(), issue('other'))
  await view.findByText('maintenance.casksRenamed:Alfred 6.app: (6.0)')
  const reinstall = view.getByLabelText('common.reinstall alfred')
  const remove = view.getByLabelText('maintenance.casksRemove alfred')
  const skip = view.getByLabelText('maintenance.casksSkip alfred')
  for (const b of [reinstall, remove, skip]) {
    expect(b.className).toBe('btn btn-xs')
  }
  view.getByText('maintenance.casksOptionReinstall')
  view.getByText('maintenance.casksOptionRemove')
  view.getByText('maintenance.casksOptionSkip')
  // The broken one keeps its own buttons, and the renamed one isn't counted for reinstall all.
  view.getByLabelText('maintenance.casksRemove other')
  expect(view.queryByText('maintenance.brokenReinstallAll')).toBeNull()
  // Nothing is said about the cask catching up when it hasn't.
  expect(view.queryByText(/maintenance.casksCaughtUp/)).toBeNull()
})

it('says plainly when the cask now matches the version on disk', async () => {
  const view = await show(renamed({ caskMatches: true, caskVersion: '6.0,2410' }))
  await view.findByText('maintenance.casksCaughtUp:6.0,2410')
})

it('does not offer Remove entry when Homebrew keeps a real file, and says which', async () => {
  const view = await show(renamed({ canRemoveEntry: false, entryBlocker: '5.8.1/Setup.pkg' }))
  await view.findByText('maintenance.casksEntryBlocked:5.8.1/Setup.pkg')
  expect(view.queryByLabelText('maintenance.casksRemove alfred')).toBeNull()
  view.getByLabelText('common.reinstall alfred')
  view.getByLabelText('maintenance.casksSkip alfred')
})

it('removes only the entry of a renamed cask, after a confirm that says the app stays', async () => {
  const view = await show(renamed())
  fireEvent.click(await view.findByLabelText('maintenance.casksRemove alfred'))
  await waitFor(() => expect(m.api.removeCaskEntry).toHaveBeenCalledExactlyOnceWith('alfred'))
  const opts = m.confirm.mock.calls[0][0]
  expect(opts.title).toBe('maintenance.casksEntryConfirmTitle:alfred')
  expect(opts.body).toBe('maintenance.casksEntryConfirmBody:alfred:Alfred 6.app')
  expect(opts.danger).toBeUndefined()
  expect(opts.checkboxes).toBeUndefined()
  // It never runs brew uninstall.
  expect(m.api.uninstall).not.toHaveBeenCalled()
  expect(m.bump).toHaveBeenCalledOnce()
  await waitFor(() => expect(m.api.checkCasks).toHaveBeenCalledTimes(2))
})

it('removes no entry when the confirm is cancelled', async () => {
  m.confirm.mockResolvedValue({ ok: false, checked: [] })
  const view = await show(renamed())
  fireEvent.click(await view.findByLabelText('maintenance.casksRemove alfred'))
  await waitFor(() => expect(m.confirm).toHaveBeenCalled())
  expect(m.api.removeCaskEntry).not.toHaveBeenCalled()
})

it('reinstalls and skips a renamed cask like any other', async () => {
  const view = await show(renamed())
  fireEvent.click(await view.findByLabelText('common.reinstall alfred'))
  await waitFor(() => expect(m.api.reinstall).toHaveBeenCalledExactlyOnceWith('alfred', true))
  fireEvent.click(await view.findByLabelText('maintenance.casksSkip alfred'))
  await waitFor(() => expect(m.api.setCaskSkipped).toHaveBeenCalledWith('alfred', true))
})

it('turns the renamed cask choices off while another job runs', async () => {
  m.api.checkCasks.mockResolvedValue(result(renamed()))
  const view = render(<BrokenCasksCard disabled />)
  for (const label of ['common.reinstall alfred', 'maintenance.casksRemove alfred', 'maintenance.casksSkip alfred']) {
    expect(((await view.findByLabelText(label)) as HTMLButtonElement).disabled).toBe(true)
  }
})

it('reinstalls after a confirm, then checks again', async () => {
  const view = await show(issue('firefox'))
  fireEvent.click(await view.findByLabelText('common.reinstall firefox'))
  await waitFor(() => expect(m.api.reinstall).toHaveBeenCalledExactlyOnceWith('firefox', true))
  expect(m.confirm.mock.calls[0][0].title).toContain('firefox')
  expect(m.bump).toHaveBeenCalledOnce()
  await waitFor(() => expect(m.api.checkCasks).toHaveBeenCalledTimes(2))
})

it('reinstalls nothing when the confirm is cancelled', async () => {
  m.confirm.mockResolvedValue({ ok: false, checked: [] })
  const view = await show(issue('firefox'))
  fireEvent.click(await view.findByLabelText('common.reinstall firefox'))
  await waitFor(() => expect(m.confirm).toHaveBeenCalled())
  expect(m.api.reinstall).not.toHaveBeenCalled()
  expect(m.api.checkCasks).toHaveBeenCalledOnce()
})

it('reinstalls them all in one confirm, leaving out a different version', async () => {
  const view = await show(issue('a'), issue('b'), issue('c', { kind: 'version-differs' }))
  fireEvent.click(await view.findByText('maintenance.brokenReinstallAll'))
  await waitFor(() => expect(m.api.reinstall).toHaveBeenCalledTimes(2))
  expect(m.api.reinstall.mock.calls.map((c) => c[0])).toEqual(['a', 'b'])
  expect(m.confirm).toHaveBeenCalledOnce()
})

it('removes the entry without force, and explains what runs first', async () => {
  const view = await show(issue('firefox', { uninstallSteps: ['quit: org.mozilla.firefox'] }))
  fireEvent.click(await view.findByLabelText('maintenance.casksRemove firefox'))
  await waitFor(() => expect(m.api.uninstall).toHaveBeenCalledExactlyOnceWith('firefox', true, false, false))
  const opts = m.confirm.mock.calls[0][0]
  expect(opts.body).toContain('maintenance.casksConfirmRemoveSteps:quit: org.mozilla.firefox')
  expect(opts.danger).toBe(true)
  // Force is a box that starts off.
  expect(opts.checkboxes).toEqual([{ label: 'maintenance.casksForce' }])
})

it('forces only when the box is ticked', async () => {
  m.confirm.mockResolvedValue({ ok: true, checked: [true] })
  const view = await show(issue('firefox'))
  fireEvent.click(await view.findByLabelText('maintenance.casksRemove firefox'))
  await waitFor(() => expect(m.api.uninstall).toHaveBeenCalledExactlyOnceWith('firefox', true, false, true))
})

it('removes nothing when cancelled', async () => {
  m.confirm.mockResolvedValue({ ok: false, checked: [false] })
  const view = await show(issue('firefox'))
  fireEvent.click(await view.findByLabelText('maintenance.casksRemove firefox'))
  await waitFor(() => expect(m.confirm).toHaveBeenCalled())
  expect(m.api.uninstall).not.toHaveBeenCalled()
})

it('skips a cask and lets it be looked at again', async () => {
  const view = await show(issue('firefox'))
  m.api.checkCasks.mockResolvedValue(result(issue('firefox', { skipped: true })))
  fireEvent.click(await view.findByLabelText('maintenance.casksSkip firefox'))
  await waitFor(() => expect(m.api.setCaskSkipped).toHaveBeenCalledWith('firefox', true))
  fireEvent.click(await view.findByLabelText('maintenance.casksStopSkipping firefox'))
  await waitFor(() => expect(m.api.setCaskSkipped).toHaveBeenLastCalledWith('firefox', false))
})

it('keeps skipped casks out of the list and says so', async () => {
  const view = await show(issue('firefox', { skipped: true }))
  await view.findByText('maintenance.casksSkipped:1')
  view.getByText('maintenance.casksNone:9')
  expect(view.queryByLabelText('common.reinstall firefox')).toBeNull()
})

it('shows an error, and checks again on request', async () => {
  m.api.checkCasks.mockRejectedValueOnce('no brew')
  const view = render(<BrokenCasksCard disabled={false} />)
  await view.findByText('no brew')
  m.api.checkCasks.mockResolvedValue(result())
  fireEvent.click(view.getByText('maintenance.casksCheck'))
  await view.findByText('maintenance.casksNone:9')
})

it('turns the buttons off while another job runs', async () => {
  m.api.checkCasks.mockResolvedValue(result(issue('firefox')))
  const view = render(<BrokenCasksCard disabled />)
  const button = (await view.findByLabelText('common.reinstall firefox')) as HTMLButtonElement
  expect(button.disabled).toBe(true)
  expect((view.getByLabelText('maintenance.casksRemove firefox') as HTMLButtonElement).disabled).toBe(true)
})
