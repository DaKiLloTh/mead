import { signal } from '@preact/signals'
import { api, type DuplicateGroup } from '../lib/api'

interface DuplicatesState {
  /** Null until a scan has finished. */
  groups: DuplicateGroup[] | null
  scanning: boolean
  error: string | null
}

/**
 * The last scan for duplicate installs. It lives outside the tab so the Dashboard
 * can count them and the results survive leaving Maintenance. A scan only reads.
 */
export const duplicatesSignal = signal<DuplicatesState>({ groups: null, scanning: false, error: null })

export async function scanDuplicates() {
  if (duplicatesSignal.peek().scanning) return
  duplicatesSignal.value = { ...duplicatesSignal.peek(), scanning: true, error: null }
  try {
    const groups = (await api.findDuplicates()) ?? []
    duplicatesSignal.value = { groups, scanning: false, error: null }
  } catch (e) {
    duplicatesSignal.value = { ...duplicatesSignal.peek(), scanning: false, error: String(e) }
  }
}

/**
 * Set when something outside Maintenance, such as the Dashboard's health row,
 * wants the Duplicates tab. Maintenance opens it and clears this.
 */
export const openDuplicatesTabSignal = signal(false)

export function openDuplicatesTab() {
  openDuplicatesTabSignal.value = true
}
