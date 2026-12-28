import { signal } from '@preact/signals'
import { reduceChat, type ChatEvent } from '../lib/assistantChat'
import { chatDraftSignal, chatEnabledSignal, chatSignal, openPanelWithoutAgent } from './AssistantChatSignal'
import { dismissPointer, pointAt } from './GuideCursorSignal'
import { requestView } from './NavigationSignal'

// A scripted tour of the app: the pointer, the views and a scripted chat, with nothing from the real assistant.
// A demo build with fake data (for the website) drives it, and so do the stories. It only uses what any
// part of the app can use: requestView, pointAt, and the chat model's own events.

export interface TourStep {
  /** Show this view first (a ViewKey). */
  openView?: string
  /** Open the chat panel. Typing, sending and replying open it by themselves. */
  openPanel?: boolean
  /** Type this into the message box, a letter at a time. */
  type?: string
  /** Send what is typed: it appears as the user's message. */
  send?: boolean
  /** Stream this as Meadow's reply. */
  reply?: string
  /** Point at this guide id (internal/uimap/uimap.json). */
  point?: string
  /** The words beside the pointer. Defaults to the control's name. */
  tip?: string
  /** Stay on this step this long (ms) after it is done. */
  waitMs?: number
}

export interface TourOptions {
  /** ms per typed letter. */
  typeMs?: number
  /** ms between reply chunks. */
  chunkMs?: number
  /** Called after each step with its index. */
  onStep?: (index: number, step: TourStep) => void
}

export type TourEnd = 'finished' | 'cancelled'

export interface TourHandle {
  cancel: () => void
  pause: () => void
  resume: () => void
  /** True while paused. */
  paused: { readonly value: boolean }
  /** Which step is running. */
  step: { readonly value: number }
  done: Promise<TourEnd>
}

const TICK = 10
class Cancelled extends Error {}

/** The words of a reply, a few at a time, so it arrives like a stream. */
export function replyChunks(text: string, words = 3): string[] {
  const parts = text.split(/(\s+)/)
  const out: string[] = []
  let cur = ''
  let n = 0
  for (const part of parts) {
    cur += part
    if (part.trim() !== '' && ++n % words === 0) {
      out.push(cur)
      cur = ''
    }
  }
  if (cur) out.push(cur)
  return out
}

let scriptedSeq = 0
function scripted(ev: Omit<ChatEvent, 'seq'>) {
  const model = chatSignal.peek()
  scriptedSeq = Math.max(scriptedSeq, model.seq) + 1
  chatSignal.value = reduceChat(model, { ...ev, seq: scriptedSeq })
}

/** Makes the chat panel usable with no assistant behind it: on, and ready for a message. */
export function prepareScriptedChat() {
  chatEnabledSignal.value = true
  scriptedSeq = Math.max(scriptedSeq, chatSignal.peek().seq)
  scripted({ type: 'state', state: 'ready' })
}

/**
 * Runs the steps in order. Cancel stops it and takes the pointer away. Pause holds it where it is, and
 * resume goes on. Each step does what it names, in this order: view, panel, type, send, reply, point, wait.
 */
export function runTour(steps: TourStep[], opts: TourOptions = {}): TourHandle {
  const typeMs = opts.typeMs ?? 35
  const chunkMs = opts.chunkMs ?? 70
  const paused = signal(false)
  const step = signal(-1)
  let cancelled = false

  /** Waits ms, counting only the time it is not paused. */
  const wait = (ms: number) =>
    new Promise<void>((resolve, reject) => {
      let left = ms
      const tick = () => {
        if (cancelled) return reject(new Cancelled())
        if (left <= 0) return resolve()
        if (!paused.peek()) left -= TICK
        setTimeout(tick, TICK)
      }
      tick()
    })

  const run = async (): Promise<TourEnd> => {
    try {
      for (let i = 0; i < steps.length; i++) {
        const s = steps[i]
        step.value = i
        if (s.openView) {
          requestView(s.openView)
          await wait(300)
        }
        const needsPanel = s.openPanel || s.type !== undefined || s.send || s.reply !== undefined
        if (needsPanel) {
          openPanelWithoutAgent()
          await wait(200)
        }
        if (s.type !== undefined) {
          chatDraftSignal.value = ''
          for (const ch of s.type) {
            chatDraftSignal.value += ch
            await wait(typeMs)
          }
        }
        if (s.send) {
          const text = chatDraftSignal.peek().trim()
          if (text) {
            scripted({ type: 'user', text })
            scripted({ type: 'state', state: 'busy' })
            chatDraftSignal.value = ''
          }
          await wait(400)
        }
        if (s.reply !== undefined) {
          if (chatSignal.peek().state !== 'busy') scripted({ type: 'state', state: 'busy' })
          for (const chunk of replyChunks(s.reply)) {
            scripted({ type: 'message', text: chunk })
            await wait(chunkMs)
          }
          scripted({ type: 'done', stopReason: 'end_turn' })
        }
        if (s.point) {
          const hold = (s.waitMs ?? 2500) + 400
          await pointAt(s.point, s.tip ?? '', hold)
        }
        await wait(s.waitMs ?? (s.point ? 2500 : 300))
        if (s.point) dismissPointer()
        opts.onStep?.(i, s)
      }
      return 'finished'
    } catch (e) {
      if (e instanceof Cancelled) return 'cancelled'
      throw e
    }
  }

  const done = run().finally(() => {
    dismissPointer()
    step.value = -1
  })
  return {
    cancel: () => {
      cancelled = true
    },
    pause: () => {
      paused.value = true
    },
    resume: () => {
      paused.value = false
    },
    paused,
    step,
    done,
  }
}
