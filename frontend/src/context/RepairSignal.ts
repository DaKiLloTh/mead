import { signal } from '@preact/signals'

/**
 * Set when something outside Maintenance, such as a Dashboard health row, wants
 * the Repair tab. Maintenance opens it and clears this.
 */
export const openRepairTabSignal = signal(false)

export function openRepairTab() {
  openRepairTabSignal.value = true
}
