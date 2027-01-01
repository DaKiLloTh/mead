// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: Record<string, string>) => (o?.name ? `${key}|${o.name}` : key) }),
}))
const m = vi.hoisted(() => ({
  api: {
    assistantAgents: vi.fn(),
    assistantStart: vi.fn(),
    assistantAsk: vi.fn(),
    assistantCancel: vi.fn(),
    assistantChat: vi.fn(),
    houseRules: vi.fn(),
  },
  requestView: vi.fn(),
}))
vi.mock('../context/NavigationSignal', () => ({ requestView: m.requestView }))
vi.mock('../lib/api', () => ({ api: m.api }))

vi.mock('@wailsio/runtime', () => ({ Events: { On: vi.fn() } }))
const project = vi.hoisted(() => ({ chooseProjectFolder: vi.fn() }))
vi.mock('../context/ProjectSetupSignal', async (orig) => ({
  ...(await orig<typeof import('../context/ProjectSetupSignal')>()),
  chooseProjectFolder: project.chooseProjectFolder,
}))

import AssistantPanel from './AssistantPanel'
import { resetHouseRulesForTests } from '../context/HouseRulesSignal'
import { settingsTargetSignal } from '../context/SettingsSignal'
import { projectSetupSignal, resetProjectSetupForTests } from '../context/ProjectSetupSignal'
import { fakeProjectPlan } from '../test/projectFixtures'
import {
  chatAgentsSignal,
  chatEnabledSignal,
  chatErrorSignal,
  chatSignal,
  panelOpenSignal,
  resetChatForTests,
} from '../context/AssistantChatSignal'
import { reduceAll, type ChatEvent } from '../lib/assistantChat'

const claude = { id: 'claude', name: 'Claude Code', path: '/x', source: '' }
function show(events: ChatEvent[], state: 'ready' | 'busy' | 'starting' | 'off' = 'ready') {
  chatSignal.value = { ...reduceAll(events), state }
}
const ev = (seq: number, e: Omit<ChatEvent, 'seq'>): ChatEvent => ({ seq, ...e })

beforeEach(() => {
  vi.resetAllMocks()
  resetChatForTests()
  resetHouseRulesForTests()
  m.api.houseRules.mockResolvedValue({ rules: [], on: true, maxRules: 20, maxLength: 200 })
  chatEnabledSignal.value = true
  panelOpenSignal.value = true
  chatAgentsSignal.value = [claude]
  m.api.assistantAgents.mockResolvedValue([claude])
  m.api.assistantAsk.mockResolvedValue(undefined)
  m.api.assistantCancel.mockResolvedValue(undefined)
  m.api.assistantStart.mockResolvedValue(undefined)
  m.api.assistantChat.mockResolvedValue({ state: 'ready', agent: 'claude', events: [] })
})
afterEach(() => {
  act(() => cleanup())
  vi.useRealTimers()
})

it('says it is off when the chat is turned off', () => {
  chatEnabledSignal.value = false
  const v = render(<AssistantPanel />)
  expect(v.getByTestId('chat-off')).toBeTruthy()
})

it('explains how to get an assistant when none is installed', () => {
  chatAgentsSignal.value = []
  show([], 'off')
  const v = render(<AssistantPanel />)
  expect(v.getByTestId('chat-no-agents')).toBeTruthy()
  expect(v.getByText('claude-agent-acp')).toBeTruthy()
})

it('shows the starting state with sending held back', () => {
  show([], 'starting')
  const v = render(<AssistantPanel />)
  expect(v.getByTestId('chat-starting')).toBeTruthy()
  const box = v.getByLabelText('assistant.inputLabel|Meadow') as HTMLTextAreaElement
  fireEvent.input(box, { target: { value: 'early' } })
  fireEvent.keyDown(box, { key: 'Enter' })
  expect(m.api.assistantAsk).not.toHaveBeenCalled()
  expect((v.getByText('assistant.send').closest('button') as HTMLButtonElement).disabled).toBe(true)
})

it('offers starter prompts that send themselves', async () => {
  show([], 'ready')
  const v = render(<AssistantPanel />)
  fireEvent.click(v.getByText('assistant.starters.pdf'))
  await waitFor(() =>
    expect(m.api.assistantAsk).toHaveBeenCalledWith('assistant.starters.pdf', expect.stringContaining('view:'))
  )
})

it('sends on Enter, keeps a newline on Shift+Enter and clears the box', async () => {
  show([], 'ready')
  const v = render(<AssistantPanel />)
  const box = v.getByLabelText('assistant.inputLabel|Meadow') as HTMLTextAreaElement
  fireEvent.input(box, { target: { value: 'search wget' } })
  fireEvent.keyDown(box, { key: 'Enter', shiftKey: true })
  expect(m.api.assistantAsk).not.toHaveBeenCalled()
  fireEvent.keyDown(box, { key: 'Enter' })
  await waitFor(() => expect(m.api.assistantAsk).toHaveBeenCalledWith('search wget', expect.stringContaining('view:')))
  await waitFor(() => expect(box.value).toBe(''))
})

it('does not send while composing text or when blank', () => {
  show([], 'ready')
  const v = render(<AssistantPanel />)
  const box = v.getByLabelText('assistant.inputLabel|Meadow') as HTMLTextAreaElement
  fireEvent.input(box, { target: { value: 'x' } })
  fireEvent.keyDown(box, { key: 'Enter', isComposing: true })
  fireEvent.input(box, { target: { value: '   ' } })
  fireEvent.keyDown(box, { key: 'Enter' })
  expect(m.api.assistantAsk).not.toHaveBeenCalled()
})

it('keeps the text and shows the reason when sending fails', async () => {
  m.api.assistantAsk.mockRejectedValue('not ready')
  show([ev(1, { type: 'message', text: 'hi' })], 'ready')
  const v = render(<AssistantPanel />)
  const box = v.getByLabelText('assistant.inputLabel|Meadow') as HTMLTextAreaElement
  fireEvent.input(box, { target: { value: 'again' } })
  fireEvent.keyDown(box, { key: 'Enter' })
  await waitFor(() => expect(chatErrorSignal.value).toBe('not ready'))
  expect(box.value).toBe('again')
  expect(await v.findByText('not ready')).toBeTruthy()
})

it('shows a tool call as its row only, even when the event carries the tool output', () => {
  const raw = { formulae: ['poppler'] }
  show(
    [
      ev(1, {
        type: 'tool',
        tool: {
          id: 't',
          title: 'Searching Homebrew for PDF tools',
          status: 'completed',
          rawOutput: raw,
          content: [{ text: 'mcp result: {}' }],
        },
      } as never),
      ev(2, { type: 'message', text: 'Homebrew has poppler.' }),
    ],
    'ready'
  )
  const v = render(<AssistantPanel />)
  expect(v.getAllByTestId('chat-tool')).toHaveLength(1)
  expect(v.getByText('Searching Homebrew for PDF tools')).toBeTruthy()
  expect(v.container.textContent).not.toContain('mcp result')
  expect(v.container.textContent).not.toContain('formulae')
})

it('draws the conversation: user, reply, thought, tools, plan and notices', () => {
  show(
    [
      ev(1, { type: 'user', text: 'what is wget?' }),
      ev(2, { type: 'thought', text: 'thinking hard' }),
      ev(3, { type: 'tool', tool: { id: 't', title: 'search wget', status: 'in_progress' } }),
      ev(4, { type: 'tool', tool: { id: 't', title: 'search wget', status: 'completed' } }),
      ev(5, {
        type: 'plan',
        plan: [
          { content: 'look it up', status: 'completed' },
          { content: 'explain', status: 'in_progress' },
          { content: 'offer', status: 'pending' },
        ],
      }),
      ev(6, { type: 'message', text: 'It is a **downloader**.\n\n- fast\n- small\n\n```\nwget url\n```' }),
      ev(7, { type: 'permission', decision: 'refused', text: 'Asked to use Run rm -rf /' }),
      ev(8, { type: 'refused', method: 'fs/read_text_file', text: 'Asked to read /etc/hosts' }),
      ev(9, { type: 'done', stopReason: 'cancelled' }),
    ],
    'ready'
  )
  const v = render(<AssistantPanel />)
  expect(v.getByText('what is wget?')).toBeTruthy()
  expect(v.getByText('thinking hard').closest('details')!.open).toBe(false)
  expect(v.getAllByTestId('chat-tool')).toHaveLength(1)
  expect(v.getByLabelText('assistant.toolStatus.completed')).toBeTruthy()
  expect(v.getByLabelText('assistant.planStatus.in_progress')).toBeTruthy()
  expect(v.getByText('downloader').tagName).toBe('STRONG')
  expect(v.getAllByRole('listitem').length).toBeGreaterThanOrEqual(5)
  const notices = v.getAllByTestId('chat-notice')
  expect(notices[0].textContent).toContain('Asked to use Run rm -rf /')
  expect(notices[0].textContent).toContain('assistant.refused')
  expect(notices[1].textContent).toContain('Asked to read /etc/hosts')
  expect(v.getByText('assistant.end.cancelled|Meadow')).toBeTruthy()
})

it('never turns reply text into HTML, and links only http and https addresses', () => {
  show([
    ev(1, {
      type: 'message',
      text: '<img src=x onerror=alert(1)> [link](https://example.com) [bad](javascript:alert(1))',
    }),
  ])
  const v = render(<AssistantPanel />)
  expect(v.container.querySelector('img')).toBeNull()
  const links = v.container.querySelectorAll('.select-text a')
  expect(links).toHaveLength(1)
  expect(links[0].getAttribute('href')).toBe('https://example.com')
  expect(v.container.textContent).toContain('<img src=x onerror=alert(1)>')
})

it('shows an error with the reason, and a retry when the assistant has stopped', async () => {
  show([ev(1, { type: 'error', text: 'The assistant stopped. sign in first' })], 'off')
  const v = render(<AssistantPanel />)
  expect(v.getByRole('alert').textContent).toContain('sign in first')
  fireEvent.click(v.getByText('common.tryAgain'))
  await waitFor(() => expect(m.api.assistantStart).toHaveBeenCalledWith('claude'))
  // It fetches the conversation afterwards. Let that finish so it does not leak into the next test.
  await waitFor(() => expect(m.api.assistantChat).toHaveBeenCalled())
  await new Promise((r) => setTimeout(r, 0))
})

it('shows busy with Stop, and Stop cancels the turn', () => {
  show([ev(1, { type: 'user', text: 'go' })], 'busy')
  const v = render(<AssistantPanel />)
  expect(v.getByTestId('chat-busy')).toBeTruthy()
  fireEvent.click(v.getByText('assistant.stop'))
  expect(m.api.assistantCancel).toHaveBeenCalled()
  expect(v.queryByText('assistant.send')).toBeNull()
})

it('the bee scowls after a refusal and works while busy', () => {
  show([ev(1, { type: 'user', text: 'go' }), ev(2, { type: 'refused', text: 'Asked to read /etc/hosts' })], 'ready')
  const v = render(<AssistantPanel />)
  expect(v.container.querySelector('.pixel-bee')!.getAttribute('data-pose')).toBe('grumpy')
  act(() => show([ev(1, { type: 'user', text: 'go' })], 'busy'))
  expect(v.container.querySelector('.pixel-bee')!.getAttribute('data-pose')).toBe('busy')
})

it('has one bee: in the empty state, and in the header once there is a conversation', () => {
  show([], 'ready')
  const v = render(<AssistantPanel />)
  expect(v.container.querySelectorAll('.pixel-bee')).toHaveLength(1)
  act(() => show([ev(1, { type: 'user', text: 'go' })], 'ready'))
  expect(v.container.querySelectorAll('.pixel-bee')).toHaveLength(1)
  expect(v.container.querySelector('header .pixel-bee')).not.toBeNull()
})

it('Escape closes the panel and the close button too', () => {
  show([], 'ready')
  const v = render(<AssistantPanel />)
  fireEvent.keyDown(v.getByLabelText('assistant.inputLabel|Meadow'), { key: 'Escape' })
  expect(panelOpenSignal.value).toBe(false)
  panelOpenSignal.value = true
  fireEvent.click(v.getByLabelText('assistant.close|Meadow'))
  expect(panelOpenSignal.value).toBe(false)
})

it('moves focus to the input when it opens and back when it closes', () => {
  const opener = document.createElement('button')
  document.body.append(opener)
  opener.focus()
  show([], 'starting')
  const v = render(<AssistantPanel />)
  expect(document.activeElement).toBe(v.getByLabelText('assistant.inputLabel|Meadow'))
  act(() => v.unmount())
  expect(document.activeElement).toBe(opener)
  opener.remove()
})

it('puts focus on the panel itself when there is nothing to type in', () => {
  chatEnabledSignal.value = false
  const v = render(<AssistantPanel />)
  expect(document.activeElement).toBe(v.getByLabelText('assistant.panelLabel|Meadow'))
})

it('reads a reply out in batches, politely', () => {
  vi.useFakeTimers()
  show([ev(1, { type: 'user', text: 'go' }), ev(2, { type: 'message', text: 'First part' })], 'busy')
  const v = render(<AssistantPanel />)
  act(() => {
    vi.advanceTimersByTime(0)
  })
  const live = v.getByTestId('chat-live')
  expect(live.getAttribute('aria-live')).toBe('polite')
  expect(live.textContent).toBe('')
  act(() => {
    show([ev(1, { type: 'user', text: 'go' }), ev(2, { type: 'message', text: 'First part and more' })], 'busy')
    vi.advanceTimersByTime(1000)
  })
  expect(live.textContent).toBe('')
  act(() => {
    vi.advanceTimersByTime(1100)
  })
  expect(live.textContent).toBe('First part and more')
  act(() => {
    show([ev(1, { type: 'user', text: 'go' }), ev(2, { type: 'message', text: 'All done.' })], 'ready')
    vi.advanceTimersByTime(0)
  })
  expect(live.textContent).toBe('All done.')
})

it('does not read out a conversation that was restored', () => {
  vi.useFakeTimers()
  show([ev(1, { type: 'message', text: 'old answer' })], 'ready')
  const v = render(<AssistantPanel />)
  act(() => {
    vi.advanceTimersByTime(5000)
  })
  expect(v.getByTestId('chat-live').textContent).toBe('')
})

it('has a Set up a project button that opens the folder chooser, also with Meadow off', () => {
  chatEnabledSignal.value = false
  const v = render(<AssistantPanel />)
  fireEvent.click(v.getByRole('button', { name: /projectSetup.panelButton/ }))
  expect(project.chooseProjectFolder).toHaveBeenCalledTimes(1)
  expect(v.getByTestId('chat-off')).toBeTruthy()
})

it('is a place to drop a folder', () => {
  const v = render(<AssistantPanel />)
  expect(v.container.querySelector('aside')!.hasAttribute('data-file-drop-target')).toBe(true)
})

it('shows the project card above the conversation, and not when there is none', () => {
  resetProjectSetupForTests()
  const v = render(<AssistantPanel />)
  expect(v.queryByTestId('project-card')).toBeNull()
  act(() => {
    projectSetupSignal.value = {
      state: 'ready',
      path: '/x',
      plan: fakeProjectPlan(),
      error: '',
      selected: [],
      preview: null,
      previewLoading: false,
      previewError: '',
      vulns: {},
      writeBrewfile: false,
      install: 'idle',
    }
  })
  const card = v.getByTestId('project-card')
  expect(card).toBeTruthy()
  expect(card.compareDocumentPosition(v.getByTestId('chat-empty')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  act(() => resetProjectSetupForTests())
})

it('says nothing about house rules when there are none, or they are off', async () => {
  show([], 'ready')
  const v = render(<AssistantPanel />)
  await waitFor(() => expect(m.api.houseRules).toHaveBeenCalled())
  expect(v.queryByTestId('chat-house-rules')).toBeNull()
  cleanup()
  m.api.houseRules.mockResolvedValue({ rules: ['a', 'b'], on: false, maxRules: 20, maxLength: 200 })
  const off = render(<AssistantPanel />)
  await waitFor(() => expect(m.api.houseRules).toHaveBeenCalledTimes(2))
  expect(off.queryByTestId('chat-house-rules')).toBeNull()
})

it('shows how many house rules are in use, with a link to edit them', async () => {
  m.api.houseRules.mockResolvedValue({ rules: ['a', 'b', 'c'], on: true, maxRules: 20, maxLength: 200 })
  show([], 'ready')
  const v = render(<AssistantPanel />)
  const note = await v.findByTestId('chat-house-rules')
  expect(note.textContent).toContain('assistant.houseRulesUsing')
  fireEvent.click(v.getByText('assistant.houseRulesEdit'))
  expect(m.requestView).toHaveBeenCalledWith('settings')
  expect(settingsTargetSignal.value?.id).toBe('settings-house-rules')
})
