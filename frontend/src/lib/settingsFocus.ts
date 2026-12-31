const CONTROLS = 'input, select, textarea, button:not([data-settings-info])'

const usable = (el: Element): el is HTMLElement => !(el as HTMLInputElement).disabled

/**
 * The control to focus for a setting: the element itself when it is a control, else the one it marks with
 * data-settings-focus, else its first control that can be used. Null while there is none yet.
 */
export function settingControl(el: HTMLElement): HTMLElement | null {
  if (el.matches(CONTROLS)) return usable(el) ? el : null
  const marked = el.querySelector('[data-settings-focus]')
  if (marked && usable(marked)) return marked
  return [...el.querySelectorAll(CONTROLS)].find(usable) ?? null
}

const WAIT_MS = 2000
const POLL_MS = 50

/**
 * Brings a setting into view and focuses its control. Its card may still be loading, so this waits for it,
 * and settles on the card itself when no control turns up. Returns a function that gives up.
 */
export function focusSetting(root: HTMLElement, id: string, done: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let waited = 0
  const attempt = () => {
    // A page that is no longer shown leaves the request for the one that is.
    if (!root.isConnected) return
    const el = root.querySelector<HTMLElement>(`[data-guide="${CSS.escape(id)}"]`)
    let control = el && settingControl(el)
    if (!control) {
      if (waited < WAIT_MS) {
        waited += POLL_MS
        timer = setTimeout(attempt, POLL_MS)
        return
      }
      if (el) {
        el.tabIndex = -1
        control = el
      }
    }
    el?.scrollIntoView({ block: 'nearest' })
    control?.focus()
    done()
  }
  // After the tab's panel has been shown: a hidden control can't take the focus.
  timer = setTimeout(attempt, 0)
  return () => clearTimeout(timer)
}
