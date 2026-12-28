// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, render, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: Record<string, unknown>) => (o?.os ? `${key} ${o.os}` : key),
    i18n: { language: 'en' },
  }),
}))
const { macOutlook } = vi.hoisted(() => ({ macOutlook: vi.fn() }))
vi.mock('../lib/api', () => ({ api: { macOutlook } }))
vi.mock('@wailsio/runtime', () => ({ Browser: { OpenURL: vi.fn() } }))

import MacOutlookCard, { formatOutlookDate } from './MacOutlookCard'

const base = {
  arch: 'x86_64',
  macos: '14.7',
  macosName: 'Sonoma',
  bottleTag: 'sonoma',
  status: 'intel',
  relevant: true,
  events: [{ kind: 'intelStops', date: '2027-09-01' }],
  checked: 5,
  builtFromSource: [{ name: 'terraform', version: '1.5.7' }],
  noBottle: [
    { name: 'terraform', version: '1.5.7' },
    { name: 'newtool', version: '2.0' },
  ],
  atRisk: [{ name: 'wget', version: '1.25' }],
}

beforeEach(() => vi.resetAllMocks())
afterEach(cleanup)

it('shows nothing on a Mac that needs no warning', async () => {
  macOutlook.mockResolvedValue({ ...base, relevant: false, status: 'ok', events: [] })
  const view = render(<MacOutlookCard />)
  await waitFor(() => expect(macOutlook).toHaveBeenCalled())
  expect(view.container.innerHTML).toBe('')
})

it('shows nothing when the check fails', async () => {
  macOutlook.mockRejectedValue(new Error('brew is busy'))
  const view = render(<MacOutlookCard />)
  await waitFor(() => expect(macOutlook).toHaveBeenCalled())
  expect(view.container.innerHTML).toBe('')
})

it('lists what builds from source and what may lose its bottle on an Intel Mac', async () => {
  macOutlook.mockResolvedValue(base)
  const view = render(<MacOutlookCard />)
  await view.findByText('outlook.title')
  expect(view.getByText('outlook.hostIntel 14.7')).toBeTruthy()
  expect(view.getByText('outlook.status.intel 14.7')).toBeTruthy()
  expect(view.getByText('September 1, 2027')).toBeTruthy()
  expect(view.getByText('outlook.event.intelStops.intel 14.7')).toBeTruthy()
  expect(view.getByText('outlook.sourceTitle')).toBeTruthy()
  expect(view.getByText('outlook.noBottleTitle')).toBeTruthy()
  expect(view.getByText('newtool')).toBeTruthy()
  expect(view.getByText('wget')).toBeTruthy()
  expect(view.queryByText('outlook.allGood')).toBeNull()
  expect(view.getByText('outlook.sourcePost').closest('a')).toBeTruthy()
})

it('omits lists that are empty and says when everything has a bottle', async () => {
  macOutlook.mockResolvedValue({ ...base, builtFromSource: [], noBottle: [], atRisk: [] })
  const view = render(<MacOutlookCard />)
  await view.findByText('outlook.allGood')
  expect(view.queryByText('outlook.sourceTitle')).toBeNull()
})

it('describes an Apple Silicon Mac that Homebrew is about to move', async () => {
  macOutlook.mockResolvedValue({
    ...base,
    arch: 'arm64',
    macos: '15.2',
    status: 'approaching',
    events: [{ kind: 'tierShift', date: '2027-09' }],
    atRisk: [],
    truncated: true,
  })
  const view = render(<MacOutlookCard />)
  await view.findByText('outlook.hostApple 15.2')
  expect(view.getByText('September 2027')).toBeTruthy()
  expect(view.getByText('outlook.event.tierShift.approaching 15.2')).toBeTruthy()
  expect(view.queryByText('outlook.atRiskTitle')).toBeNull()
  expect(view.getByText('outlook.truncated')).toBeTruthy()
})

it('formats dates for the language', () => {
  expect(formatOutlookDate('2027-09-01', 'en')).toBe('September 1, 2027')
  expect(formatOutlookDate('2027-09-01', 'de')).toBe('1. September 2027')
  expect(formatOutlookDate('2027-09', 'en')).toBe('September 2027')
  expect(formatOutlookDate('soon', 'en')).toBe('soon')
  expect(formatOutlookDate('2027-09-01', 'not a locale')).toBe('2027-09-01')
})
