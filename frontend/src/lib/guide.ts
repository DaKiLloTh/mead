import registry from '../../../internal/uimap/uimap.json'
import { ASSISTANT_NAME } from './assistantName'

// The guide: a map of mead's screen. internal/uimap/uimap.json lists each view and main control with a
// stable id, and the control carries the same id as data-guide="<id>". The assistant reads the map
// through the MCP tool ui_map and asks the window to point at an id (docs/assistant.md).
// guide.test.ts keeps the file, the code and the English text from drifting apart.

export interface GuideEntry {
  id: string
  /** A view key, "shell" (always there), "dialog:NAME" or "panel:NAME" (only while open). */
  view: string
  /** For Settings: the tab it is on. */
  tab?: string
  labelKey?: string
  label: string
  does: string
  /** What has to be true for it to be on screen, when it is not always there. */
  needs?: string
}

export const guideEntries: GuideEntry[] = registry

export function guideEntry(id: string): GuideEntry | undefined {
  return guideEntries.find((e) => e.id === id)
}

/** The English text the registry keeps for a translation: the assistant's name filled in, counts left out. */
export function guideLabelOf(text: string): string {
  return text.replaceAll('{{name}}', ASSISTANT_NAME).replace(/\s*\(?\{\{count\}\}\)?/g, '')
}

/** Whether an element takes up room on the page, so pointing at it shows something. */
function isShown(el: Element): boolean {
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0
}

/** The first element on the page with this guide id that can be seen. */
export function findGuideElement(id: string, root: ParentNode = document): HTMLElement | null {
  for (const el of root.querySelectorAll<HTMLElement>(`[data-guide="${CSS.escape(id)}"]`)) {
    if (isShown(el)) return el
  }
  return null
}

/**
 * The box to ring for an element. A bare input or checkbox sits inside the label that draws its box, so
 * that label is ringed instead.
 */
export function ringTarget(el: HTMLElement): HTMLElement {
  if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) {
    const label = el.closest('label')
    if (label && isShown(label)) return label
  }
  return el
}

/** A control's own words, for the answer to the assistant and the live region. */
export function guideName(id: string): string {
  return guideEntry(id)?.label ?? id
}
