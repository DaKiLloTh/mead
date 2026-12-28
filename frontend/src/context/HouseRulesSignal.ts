import { computed, signal } from '@preact/signals'
import { api, type HouseRules } from '../lib/api'
import { requestView } from './NavigationSignal'

// Meadow's house rules (docs/assistant.md, "House rules"): the user's short preferences, kept by the Go side
// and put in front of an assistant at the start of each new conversation. They only restrict.

const empty: HouseRules = { rules: [], on: true, maxRules: 20, maxLength: 200 }

export const houseRulesSignal = signal<HouseRules>(empty)
export const houseRulesErrorSignal = signal<string | null>(null)
/** How many rules the chat is using now: none while the switch is off. */
export const houseRulesInUseSignal = computed(() => {
  const h = houseRulesSignal.value
  return h.on ? h.rules.length : 0
})
/** Counts requests to bring the rules in Settings into view (the link in the chat). */
export const houseRulesFocusSignal = signal(0)

/** Counts saves, so a load that was answered after a save doesn't put the old list back. */
let saves = 0

export async function loadHouseRules() {
  const before = saves
  try {
    const h = await api.houseRules()
    if (saves === before) houseRulesSignal.value = { ...h, rules: h.rules ?? [] }
  } catch (e) {
    console.error('Failed to load the house rules:', e)
  }
}

/** Saves the list and the switch. Returns false, with the reason in houseRulesErrorSignal, if it was refused. */
export async function saveHouseRules(rules: string[], on: boolean) {
  houseRulesErrorSignal.value = null
  saves++
  try {
    const h = await api.setHouseRules(rules, on)
    houseRulesSignal.value = { ...h, rules: h.rules ?? [] }
    return true
  } catch (e) {
    houseRulesErrorSignal.value = String(e)
    return false
  }
}

/** Opens Settings and brings the house rules into view. */
export function showHouseRules() {
  requestView('settings')
  houseRulesFocusSignal.value++
}

export function resetHouseRulesForTests() {
  houseRulesSignal.value = empty
  houseRulesErrorSignal.value = null
  houseRulesFocusSignal.value = 0
}
