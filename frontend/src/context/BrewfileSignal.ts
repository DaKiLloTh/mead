import { signal } from '@preact/signals'
import { api, type BrewfileEntry } from '../lib/api'

/** What the kept Brewfile lists, shared by Installed, package details and Maintenance. */
export const brewfileEntries = signal<BrewfileEntry[]>([])

/** Reads the kept Brewfile again. Never rejects: a file that can't be read counts as empty. */
export async function loadBrewfileEntries(): Promise<void> {
  try {
    brewfileEntries.value = (await api.brewfileEntries()) ?? []
  } catch {
    brewfileEntries.value = []
  }
}

/** True when the entries list the package, by short or full name as brew does. */
export function isInBrewfile(entries: BrewfileEntry[], name: string, isCask: boolean): boolean {
  const kind = isCask ? 'cask' : 'brew'
  const short = (n: string) => n.toLowerCase().split('/').pop()
  return entries.some((e) => e.kind === kind && short(e.name) === short(name))
}

/** Adds the package to the kept Brewfile, or takes it out if it's there. Returns whether it is listed now. */
export async function toggleInBrewfile(name: string, tap: string, isCask: boolean): Promise<boolean> {
  if (isInBrewfile(brewfileEntries.peek(), name, isCask)) {
    await api.removeFromBrewfile(name, isCask)
  } else {
    await api.addToBrewfile(name, tap, isCask)
  }
  await loadBrewfileEntries()
  return isInBrewfile(brewfileEntries.peek(), name, isCask)
}
