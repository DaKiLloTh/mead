// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, string>) => [key, ...Object.values(opts ?? {})].join(':'),
  }),
}))
const m = vi.hoisted(() => ({
  confirm: vi.fn(),
  notify: vi.fn(),
  runAction: vi.fn(),
  bump: vi.fn(),
  api: {
    brewfileInfo: vi.fn(),
    brewfileDiff: vi.fn(),
    brewfileEntries: vi.fn(),
    pickBrewfile: vi.fn(),
    setBrewfilePath: vi.fn(),
    addToBrewfile: vi.fn(),
    removeEntryFromBrewfile: vi.fn(),
    bundleInstall: vi.fn(),
    brewfileVulns: vi.fn(),
  },
}))
vi.mock('../lib/api', () => ({ api: m.api }))
vi.mock('../context/ConfirmContext', () => ({ useConfirm: () => m.confirm }))
vi.mock('../context/JobsContext', () => ({ useJobs: () => ({ runAction: m.runAction, notify: m.notify }) }))
vi.mock('../context/RefreshSignal', async () => {
  const { signal } = await import('@preact/signals')
  return { bump: m.bump, refreshSignal: signal(0) }
})

import KeptBrewfile from './KeptBrewfile'

const info = { path: '/h/.Brewfile', custom: false, exists: true, vulnsSupported: true }
const diff = {
  path: '/h/.Brewfile',
  exists: true,
  notInstalled: [{ kind: 'brew', name: 'jq' }],
  notInFile: [
    { name: 'node', isCask: false, tap: 'homebrew/core' },
    { name: 'firefox', isCask: true, tap: '' },
  ],
  inSync: 2,
  other: 3,
}
const button = (text: string) => screen.getByText(text).closest('button') as HTMLButtonElement

beforeEach(() => {
  vi.resetAllMocks()
  m.api.brewfileInfo.mockResolvedValue(info)
  m.api.brewfileDiff.mockResolvedValue(diff)
  m.api.brewfileEntries.mockResolvedValue([])
  m.api.addToBrewfile.mockResolvedValue(undefined)
  m.api.removeEntryFromBrewfile.mockResolvedValue(undefined)
  m.api.setBrewfilePath.mockResolvedValue(undefined)
  m.confirm.mockResolvedValue({ ok: true, checked: [] })
  m.runAction.mockImplementation(async (fn: () => Promise<string>) => void (await fn()))
})
afterEach(cleanup)

it('shows the file and how it differs from this Mac', async () => {
  render(<KeptBrewfile />)
  expect(await screen.findByText('/h/.Brewfile')).toBeTruthy()
  expect(screen.getByText('jq')).toBeTruthy()
  expect(screen.getByText('node')).toBeTruthy()
  expect(screen.getByText('firefox')).toBeTruthy()
  expect(screen.getByText('keptBrewfile.otherEntries:3')).toBeTruthy()
})

it('says so when the file matches this Mac', async () => {
  m.api.brewfileDiff.mockResolvedValue({ ...diff, notInstalled: [], notInFile: [], other: 0 })
  render(<KeptBrewfile />)
  expect(await screen.findByText('keptBrewfile.matches')).toBeTruthy()
})

it('explains a missing file and hides the vulnerability check', async () => {
  m.api.brewfileInfo.mockResolvedValue({ ...info, exists: false })
  render(<KeptBrewfile />)
  expect(await screen.findByText('keptBrewfile.missingNote')).toBeTruthy()
  expect(screen.queryByText('keptBrewfile.checkVulns')).toBeNull()
})

it('hides the vulnerability check when brew vulns has no --brewfile', async () => {
  m.api.brewfileInfo.mockResolvedValue({ ...info, vulnsSupported: false })
  render(<KeptBrewfile />)
  await screen.findByText('/h/.Brewfile')
  expect(screen.queryByText('keptBrewfile.checkVulns')).toBeNull()
})

it('adds one package to the file, with its tap', async () => {
  render(<KeptBrewfile />)
  await screen.findByText('node')
  fireEvent.click(screen.getAllByText('keptBrewfile.addToFile')[0])
  await waitFor(() => expect(m.api.addToBrewfile).toHaveBeenCalledWith('node', 'homebrew/core', false))
  expect(m.notify).toHaveBeenCalledWith('success', 'keptBrewfile.addedToast:node')
})

it('adds everything that is missing from the file', async () => {
  render(<KeptBrewfile />)
  await screen.findByText('node')
  fireEvent.click(button('keptBrewfile.addAll'))
  await waitFor(() => expect(m.api.addToBrewfile).toHaveBeenCalledTimes(2))
  expect(m.api.addToBrewfile).toHaveBeenCalledWith('firefox', '', true)
})

it('removes a line from the file', async () => {
  render(<KeptBrewfile />)
  await screen.findByText('jq')
  fireEvent.click(button('keptBrewfile.removeFromFile'))
  await waitFor(() => expect(m.api.removeEntryFromBrewfile).toHaveBeenCalledWith('brew', 'jq'))
})

it('reports an edit that fails', async () => {
  m.api.addToBrewfile.mockRejectedValue('read-only file')
  render(<KeptBrewfile />)
  await screen.findByText('node')
  fireEvent.click(screen.getAllByText('keptBrewfile.addToFile')[0])
  await waitFor(() => expect(m.notify).toHaveBeenCalledWith('error', 'read-only file'))
})

it('asks before installing what is missing, and installs nothing when declined', async () => {
  m.confirm.mockResolvedValue({ ok: false, checked: [] })
  render(<KeptBrewfile />)
  await screen.findByText('jq')
  fireEvent.click(button('keptBrewfile.installMissing'))
  await waitFor(() => expect(m.confirm).toHaveBeenCalled())
  expect(m.confirm.mock.calls[0][0].body).toBe('keptBrewfile.confirmInstallBody:/h/.Brewfile:jq')
  expect(m.api.bundleInstall).not.toHaveBeenCalled()
})

it('installs once confirmed, without upgrading', async () => {
  render(<KeptBrewfile />)
  await screen.findByText('jq')
  fireEvent.click(button('keptBrewfile.installMissing'))
  await waitFor(() => expect(m.api.bundleInstall).toHaveBeenCalledWith(false))
  expect(m.bump).toHaveBeenCalled()
})

it('checks the file for vulnerabilities', async () => {
  render(<KeptBrewfile />)
  await screen.findByText('jq')
  fireEvent.click(button('keptBrewfile.checkVulns'))
  await waitFor(() => expect(m.api.brewfileVulns).toHaveBeenCalled())
})

it('chooses another file, and goes back to the default', async () => {
  m.api.pickBrewfile.mockResolvedValue('/p/Brewfile')
  render(<KeptBrewfile />)
  await screen.findByText('jq')
  m.api.brewfileInfo.mockResolvedValue({ ...info, path: '/p/Brewfile', custom: true })
  fireEvent.click(button('keptBrewfile.change'))
  await waitFor(() => expect(m.api.setBrewfilePath).toHaveBeenCalledWith('/p/Brewfile'))
  fireEvent.click(await screen.findByText('keptBrewfile.useDefault'))
  await waitFor(() => expect(m.api.setBrewfilePath).toHaveBeenCalledWith(''))
})

it('does nothing when the file picker is cancelled', async () => {
  m.api.pickBrewfile.mockResolvedValue('')
  render(<KeptBrewfile />)
  await screen.findByText('jq')
  fireEvent.click(button('keptBrewfile.change'))
  await waitFor(() => expect(m.api.pickBrewfile).toHaveBeenCalled())
  expect(m.api.setBrewfilePath).not.toHaveBeenCalled()
})

it('shows an error when the file cannot be compared', async () => {
  m.api.brewfileDiff.mockRejectedValue('permission denied')
  render(<KeptBrewfile />)
  expect(await screen.findByText('permission denied')).toBeTruthy()
})
