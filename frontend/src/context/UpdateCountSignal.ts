import { computed, effect } from '@preact/signals'
import { api } from '../lib/api'
import { outdatedSignal } from './OutdatedSignal'
import { snoozedUntil } from './UserDataContext'

const updatesSignal = computed(() =>
  (outdatedSignal.value.items ?? []).filter((p) => !snoozedUntil(p.name, p.isCask) && !p.heldDays).map((p) => p.name)
)

/**
 * How many packages can be upgraded, leaving out snoozed ones and ones held back by the wait in Settings. The sidebar, the
 * Dock icon and the menu bar all show it, and it matches the Updates page's
 * headline.
 */
export const updateCountSignal = computed(() => updatesSignal.value.length)

// Text, so checking again and finding the same updates isn't a change.
const updatesKeySignal = computed(() => (outdatedSignal.value.items ? updatesSignal.value.join('\n') : null))

let started = false

/** Keeps the Dock icon and the menu bar item current. Called once from App on mount. */
export function startUpdateCount() {
  if (started) return
  started = true
  effect(() => {
    // Until the first check is done there's nothing to say.
    if (updatesKeySignal.value === null) return
    api.setUpdates(updatesSignal.peek()).catch((e) => {
      console.error('Failed to show the number of updates:', e)
    })
  })
}
