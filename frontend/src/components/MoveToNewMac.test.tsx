// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: Record<string, unknown>) => [key, ...Object.values(o ?? {})].join(':'),
  }),
}))
const m = vi.hoisted(() => ({
  runAction: vi.fn(),
  notify: vi.fn(),
  bump: vi.fn(),
  api: {
    moveExportSummary: vi.fn(),
    exportMoveBundle: vi.fn(),
    pickMoveBundle: vi.fn(),
    previewMoveBundle: vi.fn(),
    mergeMoveData: vi.fn(),
    importMoveBundle: vi.fn(),
    finishMoveBundle: vi.fn(),
  },
}))
vi.mock('../lib/api', () => ({ api: m.api }))
vi.mock('../context/JobsContext', () => ({ useJobs: () => ({ runAction: m.runAction, notify: m.notify }) }))
vi.mock('../context/RefreshSignal', () => ({ bump: m.bump }))

import MoveToNewMac from './MoveToNewMac'

const plan = {
  manifest: {
    format: 1,
    app: 'mead',
    appVersion: '3.0.0',
    createdAt: '2026-12-20T10:00:00Z',
    arch: 'arm64',
    hasData: true,
  },
  install: [{ name: 'jq', cask: false, tap: '' }],
  present: [{ name: 'wget', cask: false, tap: '' }],
  skipped: [{ name: 'weird', cask: true, tap: '', reason: 'somethingNew' }],
  tapsToAdd: ['acme/tools'],
  tapsPresent: [],
  other: [],
  differentCpu: false,
  pins: [{ name: 'jq', cask: false }],
  services: ['postgresql@17'],
  hasData: true,
  merge: { favorites: 1, tags: 2, notes: 3, notesKept: 0, held: 0, settings: ['coolOffDays', 'unknownSetting'] },
}
const button = (text: string) => screen.getByText(text).closest('button') as HTMLButtonElement

beforeEach(() => {
  vi.resetAllMocks()
  m.api.moveExportSummary.mockResolvedValue({ favorites: 4, tagged: 1, notes: 2, held: 0, pins: 3, services: 1 })
  m.api.pickMoveBundle.mockResolvedValue('/d/mead-move.zip')
  m.api.previewMoveBundle.mockResolvedValue(plan)
  m.api.mergeMoveData.mockResolvedValue(undefined)
  m.api.importMoveBundle.mockResolvedValue('job-1')
  m.api.finishMoveBundle.mockResolvedValue(['job-2', 'job-3'])
  m.runAction.mockImplementation(async (fn: () => Promise<string>) => {
    await fn()
    return { status: 'success' }
  })
})
afterEach(cleanup)

async function open() {
  render(<MoveToNewMac />)
  fireEvent.click(button('moveMac.openButton'))
  await screen.findByRole('region', { name: 'moveMac.previewLabel' })
}

it('lists what the export holds, with counts, and hides the data rows when it is turned off', async () => {
  render(<MoveToNewMac />)
  await screen.findByText('moveMac.inPins')
  expect(screen.getByText('moveMac.inFavorites').nextSibling?.textContent).toBe('4')
  expect(screen.getByText('moveMac.inPins').nextSibling?.textContent).toBe('3')
  fireEvent.click(screen.getByRole('checkbox'))
  expect(screen.queryByText('moveMac.inPins')).toBeNull()
  expect(screen.getByText('moveMac.inBrewfile')).toBeTruthy()
  expect(screen.getByText('moveMac.otherManagers')).toBeTruthy()
})

it('exports with or without the data and shows where it went', async () => {
  m.api.exportMoveBundle.mockResolvedValue('/d/out.zip')
  render(<MoveToNewMac />)
  fireEvent.click(button('moveMac.exportButton'))
  expect(await screen.findByText('moveMac.savedTo:/d/out.zip')).toBeTruthy()
  expect(m.api.exportMoveBundle).toHaveBeenLastCalledWith([], true)
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(button('moveMac.exportButton'))
  await waitFor(() => expect(m.api.exportMoveBundle).toHaveBeenLastCalledWith([], false))
})

it('says nothing was saved when the dialog is cancelled, and shows a failure', async () => {
  m.api.exportMoveBundle.mockResolvedValueOnce('')
  render(<MoveToNewMac />)
  fireEvent.click(button('moveMac.exportButton'))
  await waitFor(() => expect(m.api.exportMoveBundle).toHaveBeenCalled())
  expect(screen.queryByText(/moveMac.savedTo/)).toBeNull()
  m.api.exportMoveBundle.mockRejectedValueOnce(new Error('no brew'))
  fireEvent.click(button('moveMac.exportButton'))
  expect((await screen.findByRole('alert')).textContent).toContain('no brew')
})

it('keeps the summary optional when counting fails', async () => {
  m.api.moveExportSummary.mockRejectedValue(new Error('x'))
  render(<MoveToNewMac />)
  expect(await screen.findByText('moveMac.inBrewfile')).toBeTruthy()
  expect(screen.queryByText('moveMac.inPins')).toBeNull()
})

it('previews a bundle without changing anything', async () => {
  await open()
  expect(m.api.previewMoveBundle).toHaveBeenCalledWith('/d/mead-move.zip')
  expect(screen.getByText('moveMac.sectionInstall:1')).toBeTruthy()
  expect(screen.getByText('moveMac.sectionPresent:1')).toBeTruthy()
  expect(screen.getByText('moveMac.sectionSkipped:1')).toBeTruthy()
  expect(screen.getByText('moveMac.sectionTaps:1')).toBeTruthy()
  // An unknown reason or setting still shows something.
  expect(screen.getByText('moveMac.skipUnavailable')).toBeTruthy()
  expect(screen.getByText(/moveMac.settingCoolOff, unknownSetting/)).toBeTruthy()
  expect(m.api.mergeMoveData).not.toHaveBeenCalled()
  expect(m.runAction).not.toHaveBeenCalled()
  expect(button('moveMac.openAnother')).toBeTruthy()
})

it('approves once: merges, installs, then pins and starts services', async () => {
  await open()
  fireEvent.click(button('moveMac.approveBoth'))
  await screen.findByText('moveMac.done')
  expect(m.api.mergeMoveData).toHaveBeenCalledWith('/d/mead-move.zip')
  expect(m.api.importMoveBundle).toHaveBeenCalledWith('/d/mead-move.zip', false)
  expect(m.api.finishMoveBundle).toHaveBeenCalledWith('/d/mead-move.zip', true, true)
  expect(m.runAction).toHaveBeenCalledTimes(3)
  expect(m.bump).toHaveBeenCalled()
})

it('leaves out what is unticked', async () => {
  await open()
  fireEvent.click(screen.getByRole('checkbox', { name: /moveMac.mergeData/ }))
  fireEvent.click(screen.getByRole('checkbox', { name: /moveMac.applyPins/ }))
  fireEvent.click(screen.getByRole('checkbox', { name: /moveMac.startServices/ }))
  fireEvent.click(button('moveMac.approveInstall'))
  await screen.findByText('moveMac.done')
  expect(m.api.mergeMoveData).not.toHaveBeenCalled()
  expect(m.api.finishMoveBundle).not.toHaveBeenCalled()
})

it('does not pin or start anything when the install fails', async () => {
  m.runAction.mockImplementation(async (fn: () => Promise<string>) => {
    await fn()
    return { status: 'error' }
  })
  await open()
  fireEvent.click(button('moveMac.approveBoth'))
  expect((await screen.findByRole('alert')).textContent).toBe('moveMac.installFailed')
  expect(m.api.finishMoveBundle).not.toHaveBeenCalled()
})

it('merges data only when there is nothing to install', async () => {
  m.api.previewMoveBundle.mockResolvedValue({ ...plan, install: [], other: [], pins: [], services: [] })
  await open()
  fireEvent.click(button('moveMac.approveMerge'))
  await screen.findByText('moveMac.done')
  expect(m.api.mergeMoveData).toHaveBeenCalled()
  expect(m.api.importMoveBundle).not.toHaveBeenCalled()
})

it('offers nothing to approve when everything is already here', async () => {
  m.api.previewMoveBundle.mockResolvedValue({
    ...plan,
    install: [],
    other: [],
    hasData: false,
    manifest: { ...plan.manifest, hasData: false },
    differentCpu: true,
  })
  await open()
  expect(screen.getByText('moveMac.nothingToDo')).toBeTruthy()
  expect(screen.getByText('moveMac.noData')).toBeTruthy()
  expect(screen.getByRole('note').textContent).toBe('moveMac.differentCpu')
  expect(screen.queryByText('moveMac.approveBoth')).toBeNull()
})

it('explains a bundle it cannot open', async () => {
  m.api.previewMoveBundle.mockRejectedValue(new Error('this bundle was made by a newer mead'))
  render(<MoveToNewMac />)
  fireEvent.click(button('moveMac.openButton'))
  expect((await screen.findByRole('alert')).textContent).toContain('newer mead')
  expect(screen.queryByRole('region', { name: 'moveMac.previewLabel' })).toBeNull()
})

it('does nothing when the file picker is cancelled or fails', async () => {
  m.api.pickMoveBundle.mockResolvedValueOnce('')
  render(<MoveToNewMac />)
  fireEvent.click(button('moveMac.openButton'))
  await waitFor(() => expect(m.api.pickMoveBundle).toHaveBeenCalled())
  expect(m.api.previewMoveBundle).not.toHaveBeenCalled()
  m.api.pickMoveBundle.mockRejectedValueOnce(new Error('no dialog'))
  fireEvent.click(button('moveMac.openButton'))
  expect((await screen.findByRole('alert')).textContent).toContain('no dialog')
})

it('shows a failed merge or install call as an error', async () => {
  m.api.mergeMoveData.mockRejectedValue(new Error('disk full'))
  await open()
  fireEvent.click(button('moveMac.approveBoth'))
  expect((await screen.findByRole('alert')).textContent).toContain('disk full')
})

it('names an Intel bundle as Intel', async () => {
  m.api.previewMoveBundle.mockResolvedValue({ ...plan, manifest: { ...plan.manifest, arch: 'x86_64' } })
  await open()
  expect(screen.getByText(/moveMac.archIntel/)).toBeTruthy()
})
