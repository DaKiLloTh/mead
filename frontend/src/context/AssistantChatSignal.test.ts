// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  handler: null as null | ((e: { data: unknown }) => void),
  api: {
    chatSettings: vi.fn(),
    setChatSettings: vi.fn(),
    assistantAgents: vi.fn(),
    assistantStart: vi.fn(),
    assistantSend: vi.fn(),
    assistantAsk: vi.fn(),
    assistantCancel: vi.fn(),
    assistantChat: vi.fn(),
    customAssistants: vi.fn(),
    removeAssistant: vi.fn(),
  },
}))
vi.mock('@wailsio/runtime', () => ({
  Events: {
    On: (_name: string, fn: (e: { data: unknown }) => void) => {
      m.handler = fn
      return () => {}
    },
  },
}))
vi.mock('../lib/api', () => ({ api: m.api }))

import {
  agentNameSignal,
  cancelTurn,
  chatAgentSignal,
  chatAgentsSignal,
  customAssistantsSignal,
  loadCustomAssistants,
  reloadAssistants,
  removeCustomAssistant,
  chatEnabledSignal,
  chatErrorSignal,
  chatSettingsErrorSignal,
  chatSignal,
  closePanel,
  loadAgents,
  loadChat,
  loadChatSettings,
  openPanel,
  panelOpenSignal,
  resetChatForTests,
  saveChatSettings,
  sendMessage,
  startAssistantEvents,
  startChat,
  togglePanel,
} from './AssistantChatSignal'

const agents = [
  { id: 'claude', name: 'Claude Code', path: '/bin/claude-agent-acp', source: '' },
  { id: 'gemini', name: 'Gemini CLI', path: '/bin/gemini', source: '' },
]
const emit = (data: unknown) => m.handler!({ data })
const flush = () => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  vi.resetAllMocks()
  resetChatForTests()
  m.api.chatSettings.mockResolvedValue({ enabled: true, agent: 'claude' })
  m.api.assistantAgents.mockResolvedValue(agents)
  m.api.assistantChat.mockResolvedValue({ state: 'off', agent: '', events: [] })
  m.api.assistantStart.mockResolvedValue(undefined)
  m.api.setChatSettings.mockResolvedValue(undefined)
})

describe('settings', () => {
  it('loads the saved settings and the installed agents', async () => {
    await loadChatSettings()
    await loadAgents()
    expect(chatEnabledSignal.value).toBe(true)
    expect(chatAgentSignal.value).toBe('claude')
    expect(chatAgentsSignal.value).toEqual(agents)
  })

  it('treats a failed agent list as none found and says why', async () => {
    m.api.assistantAgents.mockRejectedValue('boom')
    await loadAgents()
    expect(chatAgentsSignal.value).toEqual([])
    expect(chatSettingsErrorSignal.value).toBe('boom')
  })

  it('saves, and rolls back with the reason when saving fails', async () => {
    await saveChatSettings(true, 'gemini')
    expect(m.api.setChatSettings).toHaveBeenCalledWith({ enabled: true, agent: 'gemini' })
    expect(chatAgentSignal.value).toBe('gemini')
    m.api.setChatSettings.mockRejectedValue('disk full')
    await saveChatSettings(false, 'gemini')
    expect(chatEnabledSignal.value).toBe(true)
    expect(chatSettingsErrorSignal.value).toBe('disk full')
  })

  it('turning it off closes the panel and forgets the conversation', async () => {
    chatEnabledSignal.value = true
    panelOpenSignal.value = true
    chatSignal.value = { seq: 3, state: 'ready', items: [{ kind: 'user', id: 'e1', text: 'x' }] }
    await saveChatSettings(false, 'claude')
    expect(panelOpenSignal.value).toBe(false)
    expect(chatSignal.value.items).toEqual([])
  })

  it('choosing another assistant starts it when the panel is open, and waits for the panel when it is closed', async () => {
    chatEnabledSignal.value = true
    chatAgentSignal.value = 'claude'
    chatAgentsSignal.value = agents
    agentNameSignal.value = 'Claude Code'
    panelOpenSignal.value = true
    await saveChatSettings(true, 'gemini')
    await flush()
    await flush()
    expect(m.api.assistantStart).toHaveBeenCalledWith('gemini')
    expect(agentNameSignal.value).toBe('')

    m.api.assistantStart.mockClear()
    panelOpenSignal.value = false
    await saveChatSettings(true, 'claude')
    await flush()
    expect(m.api.assistantStart).not.toHaveBeenCalled()
    // Saving the same choice again changes nothing.
    panelOpenSignal.value = true
    await saveChatSettings(true, 'claude')
    await flush()
    expect(m.api.assistantStart).not.toHaveBeenCalled()
  })

  it('turning the chat off forgets the assistant name too', async () => {
    chatEnabledSignal.value = true
    agentNameSignal.value = 'Claude Code'
    await saveChatSettings(false, 'claude')
    expect(agentNameSignal.value).toBe('')
  })

  it('closes the panel when the chat turns out to be off', async () => {
    panelOpenSignal.value = true
    m.api.chatSettings.mockResolvedValue({ enabled: false, agent: '' })
    await loadChatSettings()
    expect(panelOpenSignal.value).toBe(false)
  })
})

describe('assistants the user added', () => {
  const mine = { id: 'custom-mine', name: 'Mine', command: '/bin/mine', args: [], env: {} }
  beforeEach(() => {
    m.api.customAssistants.mockResolvedValue([mine])
    m.api.removeAssistant.mockResolvedValue(undefined)
  })

  it('loads them, and reloads the list, the choice and the added ones together', async () => {
    await loadCustomAssistants()
    expect(customAssistantsSignal.value).toEqual([mine])
    customAssistantsSignal.value = []
    chatAgentsSignal.value = null
    await reloadAssistants()
    expect(customAssistantsSignal.value).toEqual([mine])
    expect(chatAgentsSignal.value).toEqual(agents)
    expect(chatAgentSignal.value).toBe('claude')
  })

  it('says why they could not be loaded', async () => {
    m.api.customAssistants.mockRejectedValue('no file')
    await loadCustomAssistants()
    expect(chatSettingsErrorSignal.value).toBe('no file')
  })

  it('removes one, then reloads what is shown', async () => {
    m.api.customAssistants.mockResolvedValue([])
    customAssistantsSignal.value = [mine]
    expect(await removeCustomAssistant('custom-mine')).toBe(true)
    expect(m.api.removeAssistant).toHaveBeenCalledWith('custom-mine')
    expect(customAssistantsSignal.value).toEqual([])
    expect(m.api.assistantChat).toHaveBeenCalled()
  })

  it('keeps the list and shows the reason when removing fails', async () => {
    m.api.removeAssistant.mockRejectedValue('read-only')
    customAssistantsSignal.value = [mine]
    expect(await removeCustomAssistant('custom-mine')).toBe(false)
    expect(customAssistantsSignal.value).toEqual([mine])
    expect(chatSettingsErrorSignal.value).toBe('read-only')
  })
})

describe('the conversation', () => {
  it('restores what the assistant already said', async () => {
    m.api.assistantChat.mockResolvedValue({
      state: 'ready',
      agent: 'claude',
      agentName: 'Claude Code',
      events: [
        { seq: 1, type: 'user', text: 'hi' },
        { seq: 2, type: 'message', text: 'hello' },
      ],
    })
    await loadChat()
    expect(chatSignal.value.items.map((i) => i.kind)).toEqual(['user', 'reply'])
    expect(chatSignal.value.state).toBe('ready')
    expect(agentNameSignal.value).toBe('Claude Code')
  })

  it('follows events and ignores one it has seen', async () => {
    startAssistantEvents()
    await flush()
    emit({ seq: 1, type: 'message', text: 'a' })
    emit({ seq: 2, type: 'message', text: 'b' })
    emit({ seq: 2, type: 'message', text: 'b' })
    expect(chatSignal.value.items).toMatchObject([{ kind: 'reply', text: 'ab' }])
  })

  it('fetches the conversation again when an event went missing', async () => {
    startAssistantEvents()
    await flush()
    emit({ seq: 1, type: 'message', text: 'a' })
    m.api.assistantChat.mockResolvedValue({
      state: 'busy',
      agent: 'claude',
      events: [
        { seq: 1, type: 'message', text: 'a' },
        { seq: 2, type: 'message', text: 'b' },
      ],
    })
    emit({ seq: 3, type: 'message', text: 'c' })
    await flush()
    expect(chatSignal.value.items).toMatchObject([{ kind: 'reply', text: 'abc' }])
    expect(chatSignal.value.seq).toBe(3)
  })

  it('holds events that arrive while the conversation is being fetched', async () => {
    let resolve!: (v: unknown) => void
    startAssistantEvents()
    await flush()
    m.api.assistantChat.mockReturnValue(new Promise((r) => (resolve = r)))
    const loaded = loadChat()
    emit({ seq: 2, type: 'message', text: 'b' })
    expect(chatSignal.value.items).toEqual([])
    resolve({ state: 'busy', agent: 'claude', events: [{ seq: 1, type: 'message', text: 'a' }] })
    await loaded
    expect(chatSignal.value.items).toMatchObject([{ kind: 'reply', text: 'ab' }])
  })
})

describe('the panel', () => {
  it('does not open while the chat is off', () => {
    openPanel()
    expect(panelOpenSignal.value).toBe(false)
  })

  it('opens, starts the assistant when it is not running, and closes', async () => {
    chatEnabledSignal.value = true
    chatAgentSignal.value = 'claude'
    openPanel()
    expect(panelOpenSignal.value).toBe(true)
    await flush()
    await flush()
    expect(m.api.assistantStart).toHaveBeenCalledWith('claude')
    closePanel()
    expect(panelOpenSignal.value).toBe(false)
    togglePanel()
    expect(panelOpenSignal.value).toBe(true)
    togglePanel()
    expect(panelOpenSignal.value).toBe(false)
  })

  it('closing the panel mid-answer stops the answer, and closing an idle one does not', async () => {
    m.api.assistantCancel.mockResolvedValue(undefined)
    chatSignal.value = { seq: 2, state: 'ready', items: [] }
    panelOpenSignal.value = true
    closePanel()
    expect(m.api.assistantCancel).not.toHaveBeenCalled()
    chatSignal.value = { seq: 3, state: 'busy', items: [] }
    panelOpenSignal.value = true
    togglePanel()
    expect(panelOpenSignal.value).toBe(false)
    expect(m.api.assistantCancel).toHaveBeenCalledTimes(1)
  })

  it('opening twice quickly starts the assistant once', async () => {
    chatEnabledSignal.value = true
    chatAgentSignal.value = 'claude'
    let finish!: () => void
    m.api.assistantStart.mockReturnValue(new Promise<void>((r) => (finish = r)))
    const first = startChat()
    const second = startChat()
    expect(second).toBe(first)
    await flush()
    finish()
    await first
    expect(m.api.assistantStart).toHaveBeenCalledTimes(1)
    await startChat()
    expect(m.api.assistantStart).toHaveBeenCalledTimes(2)
  })

  it('does not start an assistant that is already running', async () => {
    chatEnabledSignal.value = true
    m.api.assistantChat.mockResolvedValue({ state: 'ready', agent: 'claude', events: [] })
    openPanel()
    await flush()
    await flush()
    expect(m.api.assistantStart).not.toHaveBeenCalled()
  })

  it('uses the first assistant found when none is saved', async () => {
    chatAgentSignal.value = ''
    await startChat()
    expect(m.api.assistantStart).toHaveBeenCalledWith('claude')
  })

  it('keeps the reason a start failed', async () => {
    m.api.assistantStart.mockRejectedValue('sign in first')
    await startChat()
    expect(chatErrorSignal.value).toBe('sign in first')
  })
})

describe('sending', () => {
  it('sends trimmed text and ignores blanks', async () => {
    expect(await sendMessage('   ')).toBe(false)
    expect(m.api.assistantAsk).not.toHaveBeenCalled()
    m.api.assistantAsk.mockResolvedValue(undefined)
    expect(await sendMessage(' search wget ')).toBe(true)
    expect(m.api.assistantAsk).toHaveBeenCalledWith('search wget', expect.stringContaining('view: '))
  })

  it('keeps the reason a send failed', async () => {
    m.api.assistantAsk.mockRejectedValue('not ready')
    expect(await sendMessage('x')).toBe(false)
    expect(chatErrorSignal.value).toBe('not ready')
  })

  it('cancels the turn', () => {
    m.api.assistantCancel.mockResolvedValue(undefined)
    cancelTurn()
    expect(m.api.assistantCancel).toHaveBeenCalled()
  })
})
