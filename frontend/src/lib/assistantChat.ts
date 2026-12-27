// The chat panel's model: the `assistant:event` stream folded into a list of things to draw.
// The contract is docs/assistant.md (internal/assistant/events.go on the Go side).

export type ChatState = 'off' | 'starting' | 'ready' | 'busy'
export type ToolStatus = 'pending' | 'in_progress' | 'completed' | 'failed'
export type PlanStatus = 'pending' | 'in_progress' | 'completed'

export interface ChatTool {
  id: string
  title: string
  kind?: string
  status: ToolStatus
}

export interface PlanEntry {
  content: string
  priority?: string
  status: PlanStatus
}

/** The payload of the `assistant:event` Wails event. */
export interface ChatEvent {
  seq: number
  type: 'user' | 'message' | 'thought' | 'tool' | 'plan' | 'permission' | 'refused' | 'done' | 'error' | 'state'
  text?: string
  tool?: ChatTool | null
  plan?: PlanEntry[] | null
  stopReason?: 'end_turn' | 'max_tokens' | 'max_turn_requests' | 'refusal' | 'cancelled'
  state?: ChatState
  method?: string
  decision?: 'allowed' | 'refused'
}

export type ChatItem =
  | { kind: 'user'; id: string; text: string }
  | { kind: 'reply'; id: string; text: string }
  | { kind: 'thought'; id: string; text: string }
  | { kind: 'tool'; id: string; tool: ChatTool }
  | { kind: 'plan'; id: string; entries: PlanEntry[] }
  | { kind: 'notice'; id: string; text: string; decision: 'allowed' | 'refused'; method?: string }
  | { kind: 'end'; id: string; reason: NonNullable<ChatEvent['stopReason']> }
  | { kind: 'error'; id: string; text: string }

export interface ChatModel {
  /** The last event applied. Events at or below it are dropped. */
  seq: number
  state: ChatState
  items: ChatItem[]
}

export const emptyChat: ChatModel = { seq: 0, state: 'off', items: [] }

const knownStates: ChatState[] = ['off', 'starting', 'ready', 'busy']
export const asState = (s: string | undefined): ChatState =>
  knownStates.includes(s as ChatState) ? (s as ChatState) : 'off'

/**
 * Folds one event into the model. An event already seen (seq at or below the last) changes nothing.
 * Chunks of a reply or thought extend the item at the end when it is the same kind and start a new one
 * otherwise. A tool event replaces the earlier one with the same id, and a plan replaces the earlier plan.
 */
export function reduceChat(model: ChatModel, ev: ChatEvent): ChatModel {
  if (ev.seq <= model.seq) return model
  const id = `e${ev.seq}`
  const items = model.items
  const last = items[items.length - 1]
  const next = (list: ChatItem[], state: ChatState = model.state): ChatModel => ({ seq: ev.seq, state, items: list })
  switch (ev.type) {
    case 'user':
      return next([...items, { kind: 'user', id, text: ev.text ?? '' }])
    case 'message':
    case 'thought': {
      const kind = ev.type === 'message' ? 'reply' : 'thought'
      if (last && last.kind === kind) {
        return next([...items.slice(0, -1), { ...last, text: last.text + (ev.text ?? '') }])
      }
      return next([...items, { kind, id, text: ev.text ?? '' }])
    }
    case 'tool': {
      if (!ev.tool) return next(items)
      const tool = ev.tool
      const at = items.findIndex((i) => i.kind === 'tool' && i.tool.id === tool.id)
      if (at >= 0) return next(items.map((i, n) => (n === at ? { kind: 'tool', id: i.id, tool } : i)))
      return next([...items, { kind: 'tool', id, tool }])
    }
    case 'plan': {
      const entries = ev.plan ?? []
      const at = items.findIndex((i) => i.kind === 'plan')
      if (at >= 0) return next(items.map((i, n) => (n === at ? { kind: 'plan', id: i.id, entries } : i)))
      return next([...items, { kind: 'plan', id, entries }])
    }
    case 'permission':
    case 'refused':
      return next([
        ...items,
        {
          kind: 'notice',
          id,
          text: ev.text ?? '',
          decision: ev.type === 'refused' ? 'refused' : (ev.decision ?? 'refused'),
          method: ev.method,
        },
      ])
    case 'done': {
      const state = model.state === 'busy' ? 'ready' : model.state
      const reason = ev.stopReason ?? 'end_turn'
      return next(reason === 'end_turn' ? items : [...items, { kind: 'end', id, reason }], state)
    }
    case 'error':
      return next([...items, { kind: 'error', id, text: ev.text ?? '' }])
    case 'state':
      return next(items, asState(ev.state))
    default:
      return { ...model, seq: ev.seq }
  }
}

export function reduceAll(events: ChatEvent[], from: ChatModel = emptyChat): ChatModel {
  return events.reduce(reduceChat, from)
}

/** A refusal or an error is the last thing in the conversation, so the avatar can scowl. */
export function lastIsBad(items: ChatItem[]): boolean {
  const last = items[items.length - 1]
  return !!last && (last.kind === 'error' || (last.kind === 'notice' && last.decision === 'refused'))
}

// Markdown-light: paragraphs, fenced code, bullet and numbered lists, `code` and **bold**.
// Everything is text, so nothing in a reply can become HTML or a link.

export type Block =
  { type: 'p'; text: string } | { type: 'code'; text: string } | { type: 'ul' | 'ol'; items: string[] }

export function parseBlocks(src: string): Block[] {
  const blocks: Block[] = []
  const lines = src.replace(/\r\n/g, '\n').split('\n')
  let para: string[] = []
  const flush = () => {
    if (para.length) blocks.push({ type: 'p', text: para.join(' ') })
    para = []
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (/^\s*```/.test(line)) {
      flush()
      const code: string[] = []
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i])
      blocks.push({ type: 'code', text: code.join('\n') })
      continue
    }
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line)
    const number = /^\s*\d+[.)]\s+(.*)$/.exec(line)
    if (bullet || number) {
      flush()
      const type = bullet ? 'ul' : 'ol'
      const prev = blocks[blocks.length - 1]
      const item = (bullet ?? number)![1]
      if (prev && prev.type === type) prev.items.push(item)
      else blocks.push({ type, items: [item] })
      continue
    }
    if (line.trim() === '') flush()
    else para.push(line.trim())
  }
  flush()
  return blocks
}

export type Inline = { type: 'text' | 'code' | 'bold'; text: string }

export function parseInline(src: string): Inline[] {
  const out: Inline[] = []
  const re = /`([^`]+)`|\*\*([^*]+)\*\*/g
  let at = 0
  for (let m = re.exec(src); m; m = re.exec(src)) {
    if (m.index > at) out.push({ type: 'text', text: src.slice(at, m.index) })
    out.push(m[1] !== undefined ? { type: 'code', text: m[1] } : { type: 'bold', text: m[2] })
    at = m.index + m[0].length
  }
  if (at < src.length) out.push({ type: 'text', text: src.slice(at) })
  return out
}
