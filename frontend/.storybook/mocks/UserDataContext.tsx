// Storybook stand-in for ../../src/context/UserDataContext.tsx (see
// JobsContext.tsx in this same directory for why these mocks exist).
import { signal } from '@preact/signals'
import type { UserData } from '../../src/lib/api'

export const userDataSignal = signal<UserData | null>(null)
export const isFavorite = () => false
/** Reads userDataSignal, so a story can snooze packages by setting it. */
export function snoozedUntil(name: string, isCask: boolean) {
  const until = userDataSignal.value?.snoozed?.[`${isCask ? 'cask' : 'formula'}:${name}`]
  return until ? new Date(until) : null
}
export function refreshUserData() {}
export function startUserDataLoad() {}

export function useUserData() {
  return {
    data: null,
    refresh: () => {},
    isFavorite: () => false,
    toggleFavorite: async () => {},
    tagsFor: () => [] as string[],
    setTags: async () => {},
    noteFor: () => '',
    setNote: async () => {},
    snoozedUntil,
    snooze: async () => {},
    unsnooze: async () => {},
    allTags: [] as string[],
  }
}
