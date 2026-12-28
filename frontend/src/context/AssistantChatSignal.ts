import { signal } from '@preact/signals'
import { Events } from '@wailsio/runtime'
import { api, type ChatAgent, type CustomAgent } from '../lib/api'
import { screenForMessage } from './ScreenContextSignal'
import { emptyChat, asState, reduceAll, reduceChat, type ChatEvent, type ChatModel } from '../lib/assistantChat'

// The assistant chat (docs/assistant.md): Settings, the panel's open state and the conversation.
// The Go side keeps the conversation, so a panel opened later asks for it (loadChat) and then
// follows the assistant:event stream.

export const chatEnabledSignal = signal(false)
export const chatAgentSignal = signal('')
export const chatAgentsSignal = signal<ChatAgent[] | null>(null)
/** The assistants the user added (docs/assistant.md), with what is needed to edit them. */
export const customAssistantsSignal = signal<CustomAgent[]>([])
export const chatSettingsErrorSignal = signal<string | null>(null)
export const panelOpenSignal = signal(false)
export const chatSignal = signal<ChatModel>(emptyChat)
/** A failure of Start or Send that did not come as an event. Shown in the panel. */
export const chatErrorSignal = signal<string | null>(null)
export const agentNameSignal = signal('')

export async function loadChatSettings() {
  try {
    const s = await api.chatSettings()
    chatEnabledSignal.value = s.enabled
    chatAgentSignal.value = s.agent
    if (!s.enabled) panelOpenSignal.value = false
  } catch (e) {
    console.error('Failed to load the chat settings:', e)
  }
}

export async function loadAgents() {
  try {
    chatAgentsSignal.value = await api.assistantAgents()
  } catch (e) {
    chatSettingsErrorSignal.value = String(e)
    chatAgentsSignal.value = []
  }
}

export async function loadCustomAssistants() {
  try {
    customAssistantsSignal.value = await api.customAssistants()
  } catch (e) {
    chatSettingsErrorSignal.value = String(e)
  }
}

/** Re-reads what was found, what the user added and the choice, after any of them changed. */
export async function reloadAssistants() {
  await Promise.all([loadAgents(), loadCustomAssistants(), loadChatSettings()])
}

/** Forgets an assistant the user added. Returns false, with the error shown in Settings, if it failed. */
export async function removeCustomAssistant(id: string) {
  chatSettingsErrorSignal.value = null
  try {
    await api.removeAssistant(id)
  } catch (e) {
    chatSettingsErrorSignal.value = String(e)
    return false
  }
  // Removing the one in use stops the chat, so the panel's copy of it goes too.
  void loadChat()
  await reloadAssistants()
  return true
}

export async function saveChatSettings(enabled: boolean, agent: string) {
  const before = { enabled: chatEnabledSignal.peek(), agent: chatAgentSignal.peek() }
  chatEnabledSignal.value = enabled
  chatAgentSignal.value = agent
  chatSettingsErrorSignal.value = null
  try {
    await api.setChatSettings({ enabled, agent })
    if (!enabled) {
      panelOpenSignal.value = false
      chatSignal.value = emptyChat
      chatErrorSignal.value = null
      agentNameSignal.value = ''
    } else if (before.enabled && agent && agent !== before.agent) {
      // The Go side stopped the old assistant. An open panel starts the one chosen now; a closed one does
      // that when it is opened.
      chatErrorSignal.value = null
      agentNameSignal.value = ''
      if (panelOpenSignal.peek()) void startChat()
      else void loadChat()
    }
  } catch (e) {
    chatEnabledSignal.value = before.enabled
    chatAgentSignal.value = before.agent
    chatSettingsErrorSignal.value = String(e)
  }
}

// Events that arrive while the conversation is being fetched wait here, so none is applied twice
// or out of order. The model drops any event it has seen.
let loading = false
let waiting: ChatEvent[] = []

/** Replaces the model with the conversation the Go side holds. */
export async function loadChat() {
  loading = true
  try {
    const chat = await api.assistantChat()
    agentNameSignal.value = chat.agentName ?? ''
    let model = reduceAll(chat.events)
    model = { ...model, state: asState(chat.state) }
    chatSignal.value = model
  } catch (e) {
    console.error('Failed to load the conversation:', e)
  } finally {
    loading = false
    const queued = waiting
    waiting = []
    queued.forEach(onEvent)
  }
}

function onEvent(ev: ChatEvent) {
  if (loading) {
    waiting.push(ev)
    return
  }
  const model = chatSignal.peek()
  // A gap means a missed event: fetch the whole conversation again.
  if (ev.seq > model.seq + 1 && model.seq > 0) {
    waiting.push(ev)
    void loadChat()
    return
  }
  chatSignal.value = reduceChat(model, ev)
}

let started = false
/** Follows the conversation for the life of the app. Starts once. */
export function startAssistantEvents() {
  if (started) return
  started = true
  Events.On('assistant:event', (e: { data: ChatEvent }) => onEvent(e.data))
  void loadChatSettings()
  void loadChat()
  // On macOS Settings is its own window, so a change made there is picked up when this one is used again.
  window.addEventListener('focus', () => {
    void loadChatSettings()
    void loadChat()
  })
}

let starting: Promise<void> | null = null

/**
 * Starts the agent when the chat is on but not running. A start already under way is joined, not repeated:
 * a second start would replace the first one.
 */
export function startChat(): Promise<void> {
  if (starting) return starting
  starting = (async () => {
    chatErrorSignal.value = null
    try {
      if (chatAgentsSignal.peek() === null) await loadAgents()
      // Settings may have no agent saved yet: the first one found is the default.
      await api.assistantStart(chatAgentSignal.peek() || chatAgentsSignal.peek()?.[0]?.id || '')
    } catch (e) {
      chatErrorSignal.value = String(e)
    }
    await loadChat()
  })().finally(() => (starting = null))
  return starting
}

export function openPanel() {
  if (!chatEnabledSignal.peek()) return
  panelOpenSignal.value = true
  void loadChat().then(() => {
    if (chatSignal.peek().state === 'off') void startChat()
  })
}

/**
 * Shows the panel for the project card. Meadow doesn't have to be turned on for that: the scan is local, so the
 * panel opens with just the card. With Meadow on it starts as usual.
 */
export function openPanelForProject() {
  if (chatEnabledSignal.peek()) openPanel()
  else panelOpenSignal.value = true
}

/** Hides the panel. An answer still being written is stopped, so nothing goes on asking for approval unseen. */
/** Shows the panel without starting an agent: for a scripted chat (context/GuideTour.ts) that has none. */
export function openPanelWithoutAgent() {
  if (!chatEnabledSignal.peek()) return
  panelOpenSignal.value = true
}

export function closePanel() {
  panelOpenSignal.value = false
  if (chatSignal.peek().state === 'busy') cancelTurn()
}

export function togglePanel() {
  if (panelOpenSignal.peek()) closePanel()
  else openPanel()
}

/** What is typed in the panel's message box. Module state so "Ask Meadow" and the guide tour can fill it. */
export const chatDraftSignal = signal('')

/** An item the user chose to ask about ("Ask Meadow" on a failed job, a warning, an update). */
export interface AskItem {
  /** What it is, in the user's words, for the chip: "the failed job “Upgrade wget”". */
  label: string
  /** What the agent gets: the facts about it, in English. */
  detail: string
}
export const attachedSignal = signal<AskItem | null>(null)

/** The text sent ahead of a message: what is on screen if the user shares it, and the item they asked about. */
export function contextForMessage(): string {
  const parts: string[] = []
  const screen = screenForMessage()
  if (screen) parts.push(screen)
  const item = attachedSignal.peek()
  if (item) parts.push(`asking about: ${item.label}\n${item.detail}`)
  return parts.join('\n')
}

/** Opens the panel with an item as context and a suggested question in the box (Meadow must be on). */
export function askMeadow(item: AskItem, question: string) {
  if (!chatEnabledSignal.peek()) return
  attachedSignal.value = item
  chatDraftSignal.value = question
  openPanel()
}

export async function sendMessage(text: string) {
  const t = text.trim()
  if (!t) return false
  chatErrorSignal.value = null
  try {
    await api.assistantAsk(t, contextForMessage())
    attachedSignal.value = null
    return true
  } catch (e) {
    chatErrorSignal.value = String(e)
    return false
  }
}

export function cancelTurn() {
  void api.assistantCancel().catch((e) => console.error('Failed to stop the assistant:', e))
}

export function resetChatForTests() {
  chatSignal.value = emptyChat
  panelOpenSignal.value = false
  chatEnabledSignal.value = false
  chatAgentSignal.value = ''
  chatAgentsSignal.value = null
  customAssistantsSignal.value = []
  chatErrorSignal.value = null
  chatSettingsErrorSignal.value = null
  agentNameSignal.value = ''
  chatDraftSignal.value = ''
  attachedSignal.value = null
}
