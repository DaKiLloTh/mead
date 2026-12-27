// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: Record<string, unknown>) => (o && Object.keys(o).length ? `${key}:${JSON.stringify(o)}` : key),
  }),
}))
const m = vi.hoisted(() => ({
  cleanupSuggestions: vi.fn(),
  confirm: vi.fn(),
  uninstallMany: vi.fn(),
  bump: vi.fn(),
}))
vi.mock('../lib/api', () => ({ api: { cleanupSuggestions: m.cleanupSuggestions } }))
vi.mock('../context/ConfirmContext', () => ({ useConfirm: () => m.confirm }))
vi.mock('../context/RefreshSignal', () => ({ bump: m.bump }))
vi.mock('../lib/useUninstall', () => ({ useUninstallMany: () => m.uninstallMany }))

import CleanupSuggestions from './CleanupSuggestions'

const DAY = 86_400
const now = 2_000 * DAY
const item = (over: object) => ({
  name: 'x',
  isCask: false,
  desc: '',
  reason: 'unused',
  why: '',
  installedAt: now - 400 * DAY,
  lastUsedAt: now - 250 * DAY,
  lastUsedSource: 'binary',
  leaf: true,
  sizeBytes: 1024 * 1024,
  sizeHuman: '1.0 MiB',
  ...over,
})
const report = (over: object = {}) => ({
  suggestions: [
    item({ name: 'oldtool', sizeBytes: 3 * 1024 * 1024, sizeHuman: '3.0 MiB' }),
    item({ name: 'plex', isCask: true, reason: 'neverOpened', lastUsedAt: 0, lastUsedSource: '' }),
  ],
  totalBytes: 4 * 1024 * 1024,
  totalHuman: '4.0 MiB',
  excluded: [{ name: 'graphviz', isCask: false, reason: 'needed', by: ['plantuml'] }],
  checked: 100,
  noEvidence: 7,
  spotlight: true,
  generatedAt: now,
  ...over,
})

beforeEach(() => {
  vi.resetAllMocks()
  m.cleanupSuggestions.mockResolvedValue(report())
  m.confirm.mockResolvedValue({ ok: true, checked: [] })
  m.uninstallMany.mockResolvedValue(undefined)
})
afterEach(cleanup)

const pick = (name: string) =>
  fireEvent.click(screen.getByLabelText(`cleanupSuggestions.select:${JSON.stringify({ name })}`))

it('lists suggestions with the reason, evidence, size and total', async () => {
  render(<CleanupSuggestions />)
  await screen.findByText('oldtool')
  expect(screen.getByText('4.0 MiB')).toBeTruthy()
  expect(screen.getByText(`cleanupSuggestions.reasonUnused:${JSON.stringify({ days: 250 })}`)).toBeTruthy()
  expect(screen.getByText(`cleanupSuggestions.reasonNeverOpened:${JSON.stringify({ days: 400 })}`)).toBeTruthy()
  expect(screen.getByText('3.0 MiB')).toBeTruthy()
  // Where the last-used time came from is shown, and absent when there is none.
  expect(screen.getAllByText(/cleanupSuggestions.lastUsed/)).toHaveLength(1)
})

it('removes nothing until packages are picked and confirmed', async () => {
  render(<CleanupSuggestions />)
  await screen.findByText('oldtool')
  const remove = screen.getByText('cleanupSuggestions.removeSelected').closest('button') as HTMLButtonElement
  expect(remove.disabled).toBe(true)
  expect(m.uninstallMany).not.toHaveBeenCalled()
})

it('confirms, then uninstalls the picked packages without zapping and checks again', async () => {
  render(<CleanupSuggestions />)
  await screen.findByText('oldtool')
  pick('oldtool')
  pick('plex')
  fireEvent.click(screen.getByText('cleanupSuggestions.removeSelected'))
  await waitFor(() => expect(m.uninstallMany).toHaveBeenCalled())
  expect(m.confirm).toHaveBeenCalledWith(
    expect.objectContaining({ danger: true, body: expect.stringContaining('oldtool, plex') })
  )
  expect(m.uninstallMany.mock.calls[0][0]).toEqual([
    { name: 'oldtool', isCask: false, zap: false },
    { name: 'plex', isCask: true, zap: false },
  ])
  await waitFor(() => expect(m.cleanupSuggestions).toHaveBeenCalledTimes(2))
  expect(m.bump).toHaveBeenCalled()
})

it('does nothing when the confirmation is declined', async () => {
  m.confirm.mockResolvedValue({ ok: false, checked: [] })
  render(<CleanupSuggestions />)
  await screen.findByText('oldtool')
  pick('oldtool')
  fireEvent.click(screen.getByText('cleanupSuggestions.removeSelected'))
  await waitFor(() => expect(m.confirm).toHaveBeenCalled())
  expect(m.uninstallMany).not.toHaveBeenCalled()
  expect(m.cleanupSuggestions).toHaveBeenCalledTimes(1)
})

it('selects and clears every suggestion with the header box', async () => {
  render(<CleanupSuggestions />)
  await screen.findByText('oldtool')
  const all = screen.getByLabelText('cleanupSuggestions.selectAll') as HTMLInputElement
  fireEvent.click(all)
  expect(screen.getByText(/cleanupSuggestions.selectedCount/).textContent).toContain('"n":2')
  fireEvent.click(all)
  expect(screen.getByText(/cleanupSuggestions.nothingSelected/)).toBeTruthy()
})

it('says what it left out and why, and how it decides', async () => {
  render(<CleanupSuggestions />)
  await screen.findByText('oldtool')
  expect(screen.getByText(/graphviz/).textContent).toContain('cleanupSuggestions.excludedNeeded')
  expect(screen.getByText('cleanupSuggestions.howBody')).toBeTruthy()
  expect(screen.getByText(/cleanupSuggestions.noEvidence/)).toBeTruthy()
  expect(screen.queryByText('cleanupSuggestions.noSpotlight')).toBeNull()
})

it('explains when Spotlight gave no dates', async () => {
  m.cleanupSuggestions.mockResolvedValue(report({ spotlight: false, excluded: [], noEvidence: 0 }))
  render(<CleanupSuggestions />)
  await screen.findByText('cleanupSuggestions.noSpotlight')
})

it('says so when there is nothing to suggest', async () => {
  m.cleanupSuggestions.mockResolvedValue(report({ suggestions: [], totalBytes: 0, totalHuman: '0 B' }))
  render(<CleanupSuggestions />)
  await screen.findByText('cleanupSuggestions.noneTitle')
  expect(screen.queryByText('cleanupSuggestions.removeSelected')).toBeNull()
})

it('shows an error and tries again on request', async () => {
  m.cleanupSuggestions.mockRejectedValueOnce(new Error('brew is not installed'))
  render(<CleanupSuggestions />)
  await screen.findByText(/brew is not installed/)
  fireEvent.click(screen.getByText('common.tryAgain'))
  await screen.findByText('oldtool')
})

it('shows a loading row while checking, and checks again on request', async () => {
  let release!: (v: unknown) => void
  m.cleanupSuggestions.mockReturnValueOnce(new Promise((r) => (release = r)))
  render(<CleanupSuggestions />)
  expect(screen.getByText('cleanupSuggestions.checking')).toBeTruthy()
  release(report())
  await screen.findByText('oldtool')
  fireEvent.click(screen.getByText('cleanupSuggestions.checkAgain'))
  await waitFor(() => expect(m.cleanupSuggestions).toHaveBeenCalledTimes(2))
})
