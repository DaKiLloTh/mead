// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
const m = vi.hoisted(() => ({
  api: { assistantSetup: vi.fn(), setAssistantChanges: vi.fn(), copyText: vi.fn() },
}))
vi.mock('../lib/api', () => ({ api: m.api }))

import AssistantsSetting, { assistantConfig } from './AssistantsSetting'

const path = '/Applications/mead.app/Contents/MacOS/mead'
beforeEach(() => {
  vi.resetAllMocks()
  m.api.assistantSetup.mockResolvedValue({ path, command: `${path} --mcp`, allowChanges: false })
  m.api.setAssistantChanges.mockResolvedValue(undefined)
  m.api.copyText.mockResolvedValue(true)
})
afterEach(cleanup)

it('shows how to add mead to Claude Code and to other apps', async () => {
  const view = render(<AssistantsSetting />)
  await view.findByText(`claude mcp add mead -- ${path} --mcp`)
  expect(JSON.parse(assistantConfig(path))).toEqual({ mcpServers: { mead: { command: path, args: ['--mcp'] } } })
  expect(view.container.querySelectorAll('pre')[1].textContent).toBe(assistantConfig(path))
})

it('copies a setup', async () => {
  const view = render(<AssistantsSetting />)
  await view.findByText(`claude mcp add mead -- ${path} --mcp`)
  fireEvent.click(view.getAllByText('settings.assistantsCopy')[0])
  await view.findByText('settings.assistantsCopied')
  expect(m.api.copyText).toHaveBeenCalledWith(`claude mcp add mead -- ${path} --mcp`)
})

it('turns changes on, then shows what was saved', async () => {
  const view = render(<AssistantsSetting />)
  const toggle = (await view.findByRole('checkbox')) as HTMLInputElement
  expect(toggle.checked).toBe(false)
  m.api.assistantSetup.mockResolvedValue({ path, command: `${path} --mcp`, allowChanges: true })
  fireEvent.change(toggle, { target: { checked: true } })
  await waitFor(() => expect(toggle.checked).toBe(true))
  expect(m.api.setAssistantChanges).toHaveBeenCalledWith(true)
})

it('says when it could not save', async () => {
  m.api.setAssistantChanges.mockRejectedValue(new Error('read-only disk'))
  const view = render(<AssistantsSetting />)
  fireEvent.change(await view.findByRole('checkbox'), { target: { checked: true } })
  await view.findByText('settings.assistantsFailed')
})

it('says when it could not load', async () => {
  m.api.assistantSetup.mockRejectedValue(new Error('no home'))
  const view = render(<AssistantsSetting />)
  await view.findByText('settings.assistantsFailed')
  expect(view.queryByRole('checkbox')).toBeNull()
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
