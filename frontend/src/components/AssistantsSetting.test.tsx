// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
const m = vi.hoisted(() => ({
  api: {
    assistantSetup: vi.fn(),
    setAssistantPermissions: vi.fn(),
    copyText: vi.fn(),
    assistantActivity: vi.fn(),
    clearAssistantActivity: vi.fn(),
  },
}))
vi.mock('../lib/api', () => ({ api: m.api }))

import AssistantsSetting, { assistantConfig, toolOn } from './AssistantsSetting'

const path = '/Applications/mead.app/Contents/MacOS/mead'
const defaults = { enabled: true, tools: {} as Record<string, boolean>, shareNotes: true, otherTaps: false }
function setupWith(permissions = defaults, homebrewServer: string[] = []) {
  return {
    path,
    command: `${path} --mcp`,
    permissions,
    readTools: ['search', 'list_updates'],
    changeTools: ['install', 'uninstall'],
    homebrewServer,
  }
}
// Saving reads the setup again, so the mock returns whatever was saved.
beforeEach(() => {
  vi.resetAllMocks()
  let saved = setupWith()
  m.api.assistantSetup.mockImplementation(async () => saved)
  m.api.setAssistantPermissions.mockImplementation(async (p) => {
    saved = setupWith(p)
  })
  m.api.copyText.mockResolvedValue(true)
  m.api.assistantActivity.mockResolvedValue([])
})
afterEach(cleanup)

const box = (view: ReturnType<typeof render>, label: string) =>
  view.getByText(label).closest('label')!.querySelector('input') as HTMLInputElement

it('shows how to add mead to Claude Code and to other apps', async () => {
  const view = render(<AssistantsSetting />)
  await view.findByText(`claude mcp add mead -- ${path} --mcp`)
  expect(JSON.parse(assistantConfig(path))).toEqual({ mcpServers: { mead: { command: path, args: ['--mcp'] } } })
  expect(view.container.querySelectorAll('pre')[1].textContent).toBe(assistantConfig(path))
})

it('shows private tools off until they are turned on', async () => {
  m.api.assistantSetup.mockResolvedValue({
    ...setupWith({ ...defaults, tools: { search: true, job_log: false } }),
    readTools: ['search', 'job_log'],
  })
  const view = render(<AssistantsSetting />)
  await view.findByText('settings.assistantsTool.job_log')
  expect(box(view, 'settings.assistantsTool.search').checked).toBe(true)
  expect(box(view, 'settings.assistantsTool.job_log').checked).toBe(false)
})

it('starts with looking on and changing off', async () => {
  const view = render(<AssistantsSetting />)
  await view.findByText('settings.assistantsTool.search')
  expect(box(view, 'settings.assistantsEnabled').checked).toBe(true)
  expect(box(view, 'settings.assistantsTool.search').checked).toBe(true)
  expect(box(view, 'settings.assistantsShareNotes').checked).toBe(true)
  expect(box(view, 'settings.assistantsTool.install').checked).toBe(false)
  expect(box(view, 'settings.assistantsOtherTaps').checked).toBe(false)
})

it('turns one tool on without touching the others', async () => {
  const view = render(<AssistantsSetting />)
  await view.findByText('settings.assistantsTool.install')
  fireEvent.change(box(view, 'settings.assistantsTool.install'), { target: { checked: true } })
  await waitFor(() => expect(box(view, 'settings.assistantsTool.install').checked).toBe(true))
  expect(m.api.setAssistantPermissions).toHaveBeenLastCalledWith({ ...defaults, tools: { install: true } })
  expect(box(view, 'settings.assistantsTool.uninstall').checked).toBe(false)
  fireEvent.change(box(view, 'settings.assistantsTool.search'), { target: { checked: false } })
  await waitFor(() =>
    expect(m.api.setAssistantPermissions).toHaveBeenLastCalledWith({
      ...defaults,
      tools: { install: true, search: false },
    })
  )
})

it('saves notes sharing and other taps', async () => {
  const view = render(<AssistantsSetting />)
  await view.findByText('settings.assistantsShareNotes')
  fireEvent.change(box(view, 'settings.assistantsShareNotes'), { target: { checked: false } })
  await waitFor(() =>
    expect(m.api.setAssistantPermissions).toHaveBeenLastCalledWith({ ...defaults, shareNotes: false })
  )
  fireEvent.change(box(view, 'settings.assistantsOtherTaps'), { target: { checked: true } })
  await waitFor(() =>
    expect(m.api.setAssistantPermissions).toHaveBeenLastCalledWith({ ...defaults, shareNotes: false, otherTaps: true })
  )
})

it('greys out every other switch when assistants are off', async () => {
  const view = render(<AssistantsSetting />)
  await view.findByText('settings.assistantsEnabled')
  fireEvent.change(box(view, 'settings.assistantsEnabled'), { target: { checked: false } })
  await waitFor(() => expect(box(view, 'settings.assistantsTool.search').disabled).toBe(true))
  expect(box(view, 'settings.assistantsEnabled').disabled).toBe(false)
  expect(m.api.setAssistantPermissions).toHaveBeenLastCalledWith({ ...defaults, enabled: false })
})

it('works out the default for a tool it has no choice for', () => {
  expect(toolOn(defaults, 'search', false)).toBe(true)
  expect(toolOn(defaults, 'install', true)).toBe(false)
  expect(toolOn({ ...defaults, tools: { install: true } }, 'install', true)).toBe(true)
})

it('copies a setup', async () => {
  const view = render(<AssistantsSetting />)
  await view.findByText(`claude mcp add mead -- ${path} --mcp`)
  fireEvent.click(view.getAllByText('settings.assistantsCopy')[0])
  await view.findByText('settings.assistantsCopied')
  expect(m.api.copyText).toHaveBeenCalledWith(`claude mcp add mead -- ${path} --mcp`)
})

it("uses the browser's clipboard when the app can't copy", async () => {
  m.api.copyText.mockResolvedValue(false)
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  const view = render(<AssistantsSetting />)
  await view.findByText(`claude mcp add mead -- ${path} --mcp`)
  fireEvent.click(view.getAllByText('settings.assistantsCopy')[1])
  await view.findByText('settings.assistantsCopied')
  expect(writeText).toHaveBeenCalledWith(assistantConfig(path))
})

it('says nothing when neither can copy', async () => {
  m.api.copyText.mockRejectedValue(new Error('no clipboard'))
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    configurable: true,
  })
  const view = render(<AssistantsSetting />)
  await view.findByText(`claude mcp add mead -- ${path} --mcp`)
  fireEvent.click(view.getAllByText('settings.assistantsCopy')[0])
  await new Promise((r) => setTimeout(r, 50))
  expect(view.queryByText('settings.assistantsCopied')).toBeNull()
})

it('says when it could not save', async () => {
  m.api.setAssistantPermissions.mockRejectedValue(new Error('read-only disk'))
  const view = render(<AssistantsSetting />)
  await view.findByText('settings.assistantsTool.install')
  fireEvent.change(box(view, 'settings.assistantsTool.install'), { target: { checked: true } })
  await view.findByText('settings.assistantsFailed')
})

it('says when it could not load', async () => {
  m.api.assistantSetup.mockRejectedValue(new Error('no home'))
  const view = render(<AssistantsSetting />)
  await view.findByText('settings.assistantsFailed')
  expect(view.queryByRole('checkbox')).toBeNull()
})

it('says every change needs approving', async () => {
  const view = render(<AssistantsSetting />)
  await view.findByText('settings.assistantsApproveHint')
})

it('keeps each hint inside its switch label so it lines up with the label text', async () => {
  const { findByText } = render(<AssistantsSetting />)
  const hint = await findByText('settings.assistantsShareNotesHint')
  expect(hint.closest('label')?.querySelector('input[type="checkbox"]')).not.toBeNull()
})

it('warns when Homebrew own MCP server is also set up', async () => {
  m.api.assistantSetup.mockImplementation(async () => setupWith(defaults, ['Cursor', 'Codex']))
  const view = render(<AssistantsSetting />)
  const alert = await view.findByRole('alert')
  expect(alert.textContent).toContain('settings.assistantsHomebrewServer')
})

it('shows no warning when only mead is set up', async () => {
  const view = render(<AssistantsSetting />)
  await view.findByText('settings.assistantsTool.search')
  expect(view.queryByRole('alert')).toBeNull()
})
