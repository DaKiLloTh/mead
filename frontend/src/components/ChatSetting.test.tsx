// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: Record<string, string>) => (o?.name ? `${key}|${o.name}` : key) }),
}))
const m = vi.hoisted(() => ({
  api: {
    chatSettings: vi.fn(),
    setChatSettings: vi.fn(),
    assistantAgents: vi.fn(),
    customAssistants: vi.fn(),
    assistantInstallOptions: vi.fn(),
    installAssistant: vi.fn(),
    removeAssistant: vi.fn(),
    assistantChat: vi.fn(),
  },
  confirm: vi.fn(),
  runAction: vi.fn(),
  notify: vi.fn(),
}))
vi.mock('../lib/api', () => ({ api: m.api }))
vi.mock('../context/ConfirmContext', () => ({ useConfirm: () => m.confirm }))
vi.mock('../context/JobsContext', () => ({ useJobs: () => ({ runAction: m.runAction, notify: m.notify }) }))
vi.mock('./HouseRules', () => ({ default: () => <div data-testid="house-rules" /> }))
vi.mock('./CustomAssistantDialog', () => ({
  default: (p: { agent: { id: string } | null; onClose: () => void; onSaved: (id: string, name: string) => void }) => (
    <div data-testid="dialog">
      {p.agent?.id ?? 'new'}
      <button onClick={() => p.onSaved('custom-x', 'X')}>saved</button>
      <button onClick={p.onClose}>close</button>
    </div>
  ),
}))

import ChatSetting from './ChatSetting'
import { resetChatForTests } from '../context/AssistantChatSignal'

const agents = [
  { id: 'claude', name: 'Claude Code', path: '/a', source: '' },
  { id: 'gemini', name: 'Gemini CLI', path: '/b', source: '' },
]
const installs = [
  { id: 'gemini', name: 'Gemini CLI', formula: 'gemini-cli' },
  { id: 'opencode', name: 'OpenCode', formula: 'opencode' },
]
const mine = { id: 'custom-mine', name: 'Mine', command: '/bin/mine', args: [], env: {} }
beforeEach(() => {
  vi.resetAllMocks()
  resetChatForTests()
  m.api.chatSettings.mockResolvedValue({ enabled: false, agent: '' })
  m.api.assistantAgents.mockResolvedValue(agents)
  m.api.setChatSettings.mockResolvedValue(undefined)
  m.api.customAssistants.mockResolvedValue([])
  m.api.assistantInstallOptions.mockResolvedValue(installs)
  m.api.assistantChat.mockResolvedValue({ state: 'off', agent: '', events: [] })
  m.api.removeAssistant.mockResolvedValue(undefined)
  m.confirm.mockResolvedValue({ ok: true, checked: [] })
  m.runAction.mockResolvedValue({ status: 'success' })
})
afterEach(cleanup)

it('is off by default and says what leaves the Mac', async () => {
  const v = render(<ChatSetting />)
  const sw = (await v.findByRole('checkbox')) as HTMLInputElement
  expect(sw.checked).toBe(false)
  expect(v.getByTestId('chat-privacy').textContent).toBe('settings.chatPrivacy')
})

it('turns on with the first agent found when none was chosen', async () => {
  const v = render(<ChatSetting />)
  fireEvent.click(await v.findByRole('checkbox'))
  await waitFor(() => expect(m.api.setChatSettings).toHaveBeenCalledWith({ enabled: true, agent: 'claude' }))
})

it('picks an agent', async () => {
  m.api.chatSettings.mockResolvedValue({ enabled: true, agent: 'claude' })
  const v = render(<ChatSetting />)
  const select = (await v.findByLabelText('settings.chatAgent')) as HTMLSelectElement
  await waitFor(() => expect(select.value).toBe('claude'))
  fireEvent.change(select, { target: { value: 'gemini' } })
  await waitFor(() => expect(m.api.setChatSettings).toHaveBeenCalledWith({ enabled: true, agent: 'gemini' }))
})

it('explains how to install an agent when there is none, and keeps the switch off', async () => {
  m.api.assistantAgents.mockResolvedValue([])
  const v = render(<ChatSetting />)
  expect(await v.findByTestId('chat-no-agents-setting')).toBeTruthy()
  expect((v.getByRole('checkbox') as HTMLInputElement).disabled).toBe(true)
  expect(v.getByText('claude-agent-acp').getAttribute('href')).toContain('claude-agent-acp')
})

it('shows why saving failed', async () => {
  m.api.setChatSettings.mockRejectedValue('read-only')
  const v = render(<ChatSetting />)
  fireEvent.click(await v.findByRole('checkbox'))
  expect(await v.findByText('read-only')).toBeTruthy()
})

it('says where each assistant came from in the picker', async () => {
  m.api.assistantAgents.mockResolvedValue([
    ...agents,
    { id: 'zed-claude-acp', name: 'Claude Agent', path: '/z', source: 'zed' },
    { id: 'custom-mine', name: 'Mine', path: '/bin/mine', source: 'custom' },
  ])
  const v = render(<ChatSetting />)
  const select = (await v.findByLabelText('settings.chatAgent')) as HTMLSelectElement
  await waitFor(() => expect(select.options.length).toBe(4))
  expect([...select.options].map((o) => o.textContent)).toEqual([
    'Claude Code',
    'Gemini CLI',
    'settings.chatFromZed|Claude Agent',
    'settings.chatCustomTag|Mine',
  ])
})

it('offers one-click installs when none is found, after a confirm, and refreshes afterwards', async () => {
  m.api.assistantAgents.mockResolvedValueOnce([]).mockResolvedValue(agents)
  const v = render(<ChatSetting />)
  fireEvent.click(await v.findByText('settings.chatInstallButton|Gemini CLI'))
  await waitFor(() => expect(m.api.installAssistant).not.toHaveBeenCalled())
  await waitFor(() => expect(m.runAction).toHaveBeenCalled())
  expect(m.confirm).toHaveBeenCalledWith(
    expect.objectContaining({
      title: 'settings.chatInstallConfirmTitle|Gemini CLI',
      body: 'settings.chatInstallConfirmBody|Gemini CLI',
    })
  )
  // runAction gets the call that starts the job.
  await m.runAction.mock.calls[0][0]()
  expect(m.api.installAssistant).toHaveBeenCalledWith('gemini')
  expect(await v.findByLabelText('settings.chatAgent')).toBeTruthy()
})

it('installs nothing when the confirm is declined, and does not refresh after a failed job', async () => {
  m.api.assistantAgents.mockResolvedValue([])
  const v = render(<ChatSetting />)
  m.confirm.mockResolvedValueOnce({ ok: false, checked: [] })
  fireEvent.click(await v.findByText('settings.chatInstallButton|OpenCode'))
  await waitFor(() => expect(m.confirm).toHaveBeenCalled())
  expect(m.runAction).not.toHaveBeenCalled()
  m.runAction.mockResolvedValueOnce({ status: 'error' })
  const before = m.api.assistantAgents.mock.calls.length
  fireEvent.click(v.getByText('settings.chatInstallButton|OpenCode'))
  await waitFor(() => expect(m.runAction).toHaveBeenCalled())
  await new Promise((r) => setTimeout(r))
  expect(m.api.assistantAgents.mock.calls.length).toBe(before)
})

it('offers adding one, even with none found', async () => {
  m.api.assistantAgents.mockResolvedValue([])
  const v = render(<ChatSetting />)
  fireEvent.click(await v.findByText('settings.chatAdd'))
  expect(v.getByTestId('dialog').textContent).toContain('new')
  fireEvent.click(v.getByText('close'))
  expect(v.queryByTestId('dialog')).toBeNull()
})

it('lists the assistants added, to edit and remove', async () => {
  m.api.customAssistants.mockResolvedValue([mine])
  const v = render(<ChatSetting />)
  await v.findByTestId('custom-assistants')
  fireEvent.click(v.getByLabelText('settings.chatEdit: Mine'))
  expect(v.getByTestId('dialog').textContent).toContain('custom-mine')
  fireEvent.click(v.getByText('saved'))
  await waitFor(() => expect(m.notify).toHaveBeenCalledWith('success', 'settings.chatSaved|X'))
  fireEvent.click(v.getByText('close'))
  m.api.customAssistants.mockResolvedValue([])
  fireEvent.click(v.getByLabelText('settings.chatRemove: Mine'))
  await waitFor(() => expect(m.api.removeAssistant).toHaveBeenCalledWith('custom-mine'))
  expect(m.confirm).toHaveBeenCalledWith(
    expect.objectContaining({ danger: true, title: 'settings.chatRemoveTitle|Mine' })
  )
  await waitFor(() => expect(v.queryByTestId('custom-assistants')).toBeNull())
})

it('keeps an assistant when the remove is declined', async () => {
  m.api.customAssistants.mockResolvedValue([mine])
  m.confirm.mockResolvedValue({ ok: false, checked: [] })
  const v = render(<ChatSetting />)
  fireEvent.click(await v.findByLabelText('settings.chatRemove: Mine'))
  await waitFor(() => expect(m.confirm).toHaveBeenCalled())
  expect(m.api.removeAssistant).not.toHaveBeenCalled()
})

it('offers the screen switch only while Meadow is on, and it remembers the choice', async () => {
  const { screenSharingSignal, resetScreenForTests } = await import('../context/ScreenContextSignal')
  resetScreenForTests()
  localStorage.clear()
  const off = render(<ChatSetting />)
  await off.findByRole('checkbox')
  expect(off.queryByTestId('screen-context-body')).toBeNull()
  off.unmount()

  m.api.chatSettings.mockResolvedValue({ enabled: true, agent: 'claude' })
  const on = render(<ChatSetting />)
  const label = await on.findByText('settings.screenContextTitle|Meadow')
  const sw = label.closest('label')!.querySelector('input') as HTMLInputElement
  expect(sw.checked).toBe(true)
  expect(on.getByTestId('screen-context-body').textContent).toBe('settings.screenContextBody|Meadow')
  fireEvent.click(sw)
  expect(screenSharingSignal.value).toBe(false)
  expect(localStorage.getItem('meadowScreenContext')).toBe('off')
  resetScreenForTests()
})
