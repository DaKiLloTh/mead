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

const officialPrefixes = ['homebrew/core/', 'homebrew/cask/', 'homebrew/homebrew-core/', 'homebrew/homebrew-cask/']

/** Lowercases a name and drops an official tap prefix, so homebrew/core/wget is wget. */
function normalName(name: string): string {
  const n = name.trim().toLowerCase()
  const prefix = officialPrefixes.find((p) => n.startsWith(p))
  return prefix ? n.slice(prefix.length) : n
}

/** The name as a Brewfile writes it: short for homebrew's own taps, tap/name for any other. */
export function brewfileName(name: string, tap = ''): string {
  if (!tap || tap === 'homebrew/core' || tap === 'homebrew/cask' || name.startsWith(tap + '/')) return name
  return `${tap}/${name}`
}

/**
 * True when the entries list the package. Names are compared in full: a tap's package only matches the
 * same tap's entry, and the official tap prefixes are optional.
 */
export function isInBrewfile(entries: BrewfileEntry[], name: string, isCask: boolean, tap = ''): boolean {
  const kind = isCask ? 'cask' : 'brew'
  const want = normalName(brewfileName(name, tap))
  return entries.some((e) => e.kind === kind && normalName(e.name) === want)
}

/** Adds the package to the kept Brewfile, or takes it out if it's there. Returns whether it is listed now. */
export async function toggleInBrewfile(name: string, tap: string, isCask: boolean): Promise<boolean> {
  if (isInBrewfile(brewfileEntries.peek(), name, isCask, tap)) {
    await api.removeFromBrewfile(brewfileName(name, tap), isCask)
  } else {
    await api.addToBrewfile(name, tap, isCask)
  }
  await loadBrewfileEntries()
  return isInBrewfile(brewfileEntries.peek(), name, isCask, tap)
}
