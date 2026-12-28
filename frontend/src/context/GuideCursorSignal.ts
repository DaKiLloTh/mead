import { signal } from '@preact/signals'
import { Events } from '@wailsio/runtime'
import { api } from '../lib/api'
import { findGuideElement, guideEntry, guideName } from '../lib/guide'
import { holdTime } from '../lib/guidePlace'
import { openPanel } from './AssistantChatSignal'
import { requestView } from './NavigationSignal'
import { screenViewSignal } from './ScreenContextSignal'

// The virtual cursor (components/GuideCursor.tsx): where Meadow is pointing. It only shows. It never
// clicks, types or focuses anything, and the user does what the tip says.

export interface Pointing {
  id: string
  tip: string
  /** Counts up, so pointing at the same control again restarts the flight. */
  n: number
  /** How long to stay, in ms. A tour holds it for the length of its step. */
  holdMs: number
}

export const pointingSignal = signal<Pointing | null>(null)
/** What a screen reader hears when the pointer appears. */
export const pointerAnnouncementSignal = signal('')

let counter = 0

export function dismissPointer() {
  pointingSignal.value = null
}

export interface PointResult {
  ok: boolean
  /** For the assistant: what was shown, or why nothing was. */
  message: string
}

const SHOW_WAIT_MS = 1500
const POLL_MS = 50

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

async function waitForElement(id: string): Promise<HTMLElement | null> {
  for (let waited = 0; waited <= SHOW_WAIT_MS; waited += POLL_MS) {
    const el = findGuideElement(id)
    if (el) return el
    await sleep(POLL_MS)
  }
  return null
}

const isView = (view: string) => !view.includes(':') && view !== 'shell'

/**
 * Shows the pointer at a control. Opens the control's view first when it is in another one, and the chat
 * panel for its own controls. A control inside a dialog or behind a condition can only be shown while it is
 * on screen, and the answer says what it needs.
 */
export async function pointAt(id: string, tip = '', holdMs?: number): Promise<PointResult> {
  const entry = guideEntry(id)
  if (!entry) return { ok: false, message: `"${id}" isn't a known control. Use ui_map to find its id.` }
  if (isView(entry.view) && screenViewSignal.peek() !== entry.view) requestView(entry.view)
  if (entry.view === 'panel:assistant') openPanel()
  const el = await waitForElement(id)
  if (!el) {
    const where = isView(entry.view)
      ? `in the ${guideName(`nav-${entry.view}`)} view`
      : `(${entry.view.replace(':', ' ')})`
    const needs = entry.needs ? ` It is only there with: ${entry.needs}.` : ''
    return { ok: false, message: `"${entry.label}" ${where} isn't on screen right now.${needs}` }
  }
  const shown = tip || entry.label
  pointingSignal.value = { id, tip: shown, n: ++counter, holdMs: holdMs ?? holdTime(shown) }
  pointerAnnouncementSignal.value = shown
  return {
    ok: true,
    message: `Showing the user "${entry.label}"${isView(entry.view) ? ` in the ${guideName(`nav-${entry.view}`)} view` : ''}. It is not clicked: the user does that.`,
  }
}

/** The event the Go side sends (internal/app/assistantui.go). */
export interface UIEvent {
  id: number
  action: 'ui_open_view' | 'ui_point'
  target: string
  tip?: string
}

/** Does what the assistant asked and tells the Go side how it went, so the assistant can say so. */
export async function handleUIEvent(ev: UIEvent) {
  let result: PointResult
  if (ev.action === 'ui_open_view') {
    requestView(ev.target)
    result = { ok: true, message: `Opened the ${guideName(`nav-${ev.target}`)} view.` }
  } else {
    result = await pointAt(ev.target, ev.tip ?? '')
  }
  try {
    await api.uiReport(ev.id, result.ok, result.message)
  } catch (e) {
    console.error('Failed to answer the assistant:', e)
  }
}

let started = false
/** Follows the assistant's requests for the life of the app. Starts once. */
export function startGuideEvents() {
  if (started) return
  started = true
  Events.On('assistant:ui', (e: { data: UIEvent }) => void handleUIEvent(e.data))
}

export function resetGuideCursorForTests() {
  pointingSignal.value = null
  pointerAnnouncementSignal.value = ''
}
