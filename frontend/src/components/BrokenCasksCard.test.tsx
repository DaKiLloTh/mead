// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => [key, ...Object.values(opts ?? {})].join(':'),
  }),
}))
const m = vi.hoisted(() => ({
  api: { checkCasks: vi.fn(), reinstall: vi.fn(), uninstall: vi.fn(), setCaskSkipped: vi.fn() },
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

it('shows an app that updated itself to a new name softly, with no Remove entry', async () => {
  const view = await show(
    issue('alfred', {
      kind: 'renamed',
      missing: ['/Applications/Alfred 5.app'],
      renamedTo: '/Applications/Alfred 6.app',
      onDisk: '6.0',
    }),
    issue('other')
  )
  await view.findByText('maintenance.casksRenamed:Alfred 6.app: (6.0)')
  expect(view.queryByLabelText('maintenance.casksRemove alfred')).toBeNull()
  view.getByLabelText('common.reinstall alfred')
  view.getByLabelText('maintenance.casksRemove other')
  // It isn't counted: with one other broken cask there's no reinstall all.
  expect(view.queryByText('maintenance.brokenReinstallAll')).toBeNull()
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
