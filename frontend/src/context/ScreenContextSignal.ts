import type { TFunction } from 'i18next'
import { signal, untracked, useSignalEffect } from '@preact/signals'
import { guideEntry, guideName } from '../lib/guide'

// What is on screen, for Meadow (docs/assistant.md, "What Meadow sees"). Views and dialogs report what they
// show into the signals below, and captureScreen() adds the visible error text from the page. Only what is on
// screen goes in: nothing is read from the user's notes, tags or data unless the page is showing it.

/** The view the window is on (a ViewKey), set by App. */
export const screenViewSignal = signal<string>('dashboard')
/** The package whose details are open, set by the package dialog while it is open. */
export const screenPackageSignal = signal<{ name: string; isCask: boolean } | null>(null)
/** What each mounted view has filtered or searched, by view. Views set theirs with useScreenReport. */
export const screenFiltersSignal = signal<Record<string, string[]>>({})

const STORAGE_KEY = 'meadowScreenContext'

function readStored(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'off'
  } catch {
    return true
  }
}

/** Whether Meadow gets the screen with each message. On unless the user turned it off. */
export const screenSharingSignal = signal(readStored())

export function setScreenSharing(on: boolean) {
  screenSharingSignal.value = on
  try {
    localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off')
  } catch {
    // The choice still holds until the window closes.
  }
}

// Settings is its own window on macOS, so a change made there reaches this one through storage.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) screenSharingSignal.value = readStored()
  })
}

/**
 * A view reports what it filters while it is mounted: `useScreenReport('installed', () => [...])`. The list
 * is plain words such as `tab: outdated` and `search: "pdf"`. It is removed again when the view goes.
 */
export function useScreenReport(key: string, filters: () => string[]) {
  useSignalEffect(() => {
    const list = filters().filter((s) => s !== '')
    untracked(() => (screenFiltersSignal.value = { ...screenFiltersSignal.peek(), [key]: list }))
    return () => {
      const { [key]: _gone, ...rest } = screenFiltersSignal.peek()
      screenFiltersSignal.value = rest
    }
  })
}

export interface ScreenContext {
  view: string
  viewTitle: string
  pkg: { name: string; isCask: boolean } | null
  dialog: string
  errors: string[]
  filters: string[]
}

const MAX_ERRORS = 3
const MAX_ERROR_CHARS = 240
const MAX_FILTERS = 6

function isShown(el: Element): boolean {
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0
}

/** The name of the dialog on top, from its own label. */
function openDialogName(): string {
  const open = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')]
  const top = open[open.length - 1]
  if (!top) return ''
  const label = top.getAttribute('aria-label')
  if (label) return label.trim()
  const by = top.getAttribute('aria-labelledby')
  return (by ? document.getElementById(by)?.textContent : '')?.trim() ?? ''
}

/** Error text the page is showing: alerts that can be seen, apart from the chat's own. */
function visibleErrors(): string[] {
  const out: string[] = []
  for (const el of document.querySelectorAll('[role="alert"]')) {
    if (el.closest('.assistant-panel') || !isShown(el)) continue
    const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (text && !out.includes(text))
      out.push(text.length > MAX_ERROR_CHARS ? `${text.slice(0, MAX_ERROR_CHARS)}…` : text)
    if (out.length === MAX_ERRORS) break
  }
  return out
}

/** Reads the screen now. */
export function captureScreen(): ScreenContext {
  const view = screenViewSignal.peek()
  return {
    view,
    viewTitle: guideEntry(`nav-${view}`)?.label ?? view,
    pkg: screenPackageSignal.peek(),
    dialog: openDialogName(),
    errors: visibleErrors(),
    filters: Object.values(screenFiltersSignal.peek()).flat().slice(0, MAX_FILTERS),
  }
}

/**
 * The text the agent gets, one `name: value` line each. English, because it is for the model. The format is
 * documented in docs/assistant.md.
 */
export function describeScreen(c: ScreenContext): string {
  const lines = [`view: ${c.viewTitle}`]
  if (c.pkg) lines.push(`selected package: ${c.pkg.name} (${c.pkg.isCask ? 'cask' : 'formula'})`)
  if (c.dialog) lines.push(`open dialog: ${c.dialog}`)
  if (c.filters.length > 0) lines.push(`filters: ${c.filters.join('; ')}`)
  if (c.errors.length > 0) {
    lines.push('errors showing:')
    for (const e of c.errors) lines.push(`- ${e}`)
  }
  return lines.join('\n')
}

/** What the chip above the message box says, in the user's language. `t` is i18next's. */
export function chipText(c: ScreenContext, t: TFunction): string {
  const parts = [t('assistant.ctxView', { view: c.viewTitle })]
  if (c.pkg) parts.push(t('assistant.ctxPackage', { name: c.pkg.name }))
  if (c.dialog) parts.push(t('assistant.ctxDialog', { name: c.dialog }))
  for (const f of c.filters) parts.push(f)
  if (c.errors.length > 0) parts.push(t('assistant.ctxErrors', { count: c.errors.length }))
  return parts.join(', ')
}

/** The screen as it goes with a message, or "" when the user turned sharing off. */
export function screenForMessage(): string {
  return screenSharingSignal.peek() ? describeScreen(captureScreen()) : ''
}

export function guideLabel(id: string) {
  return guideName(id)
}

export function resetScreenForTests() {
  screenViewSignal.value = 'dashboard'
  screenPackageSignal.value = null
  screenFiltersSignal.value = {}
  screenSharingSignal.value = true
}
