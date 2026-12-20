import { computed, effect } from '@preact/signals'
import { api } from '../lib/api'
import { outdatedSignal } from './OutdatedSignal'
import { snoozedUntil } from './UserDataContext'

/**
 * How many packages can be upgraded, leaving out snoozed ones. The sidebar and
 * the Dock icon both show it, and it matches the Updates page's headline.
 */
export const updateCountSignal = computed(
  () => (outdatedSignal.value.items ?? []).filter((p) => !snoozedUntil(p.name, p.isCask)).length
)

let started = false

/** Keeps the number on mead's Dock icon current. Called once from App on mount. */
export function startDockBadge() {
  if (started) return
  started = true
  effect(() => {
    api.setUpdateCount(updateCountSignal.value).catch((e) => {
      console.error('Failed to update the Dock icon:', e)
    })
  })
}
