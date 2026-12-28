import { signal } from '@preact/signals'

/**
 * Set when something outside Maintenance, such as the command palette, wants
 * the "Move to a new Mac" tab. Maintenance opens it and clears this.
 */
export const openMoveTabSignal = signal(false)

export function openMoveTab() {
  openMoveTabSignal.value = true
}
