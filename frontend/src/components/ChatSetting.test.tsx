// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: Record<string, string>) => (o?.name ? `${key}|${o.name}` : key) }),
}))
const m = vi.hoisted(() => ({
  api: { chatSettings: vi.fn(), setChatSettings: vi.fn(), assistantAgents: vi.fn() },
}))
vi.mock('../lib/api', () => ({ api: m.api }))

import ChatSetting from './ChatSetting'
import { resetChatForTests } from '../context/AssistantChatSignal'

const agents = [
  { id: 'claude', name: 'Claude Code', path: '/a' },
  { id: 'gemini', name: 'Gemini CLI', path: '/b' },
]
beforeEach(() => {
  vi.resetAllMocks()
  resetChatForTests()
  m.api.chatSettings.mockResolvedValue({ enabled: false, agent: '' })
  m.api.assistantAgents.mockResolvedValue(agents)
  m.api.setChatSettings.mockResolvedValue(undefined)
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
