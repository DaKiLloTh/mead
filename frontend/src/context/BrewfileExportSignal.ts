import { effect, signal } from '@preact/signals'
import type { BundleEntryType } from '../lib/api'

/** What an export can leave out, as the tick boxes group it. */
export const EXPORT_GROUPS = [
  { key: 'formulae', labelKey: 'maintenance.exportFormulae', types: ['formula'] },
  { key: 'casks', labelKey: 'maintenance.exportCasks', types: ['cask'] },
  { key: 'taps', labelKey: 'maintenance.exportTaps', types: ['tap'] },
  { key: 'mas', labelKey: 'maintenance.exportAppStore', types: ['mas'] },
  { key: 'editors', labelKey: 'maintenance.exportEditors', types: ['vscode'] },
  {
    key: 'other',
    labelKey: 'maintenance.exportOther',
    types: ['npm', 'cargo', 'go', 'uv', 'krew', 'flatpak', 'winget'],
  },
] as const satisfies { key: string; labelKey: string; types: BundleEntryType[] }[]

export type ExportGroup = (typeof EXPORT_GROUPS)[number]['key']

const STORAGE_KEY = 'brewfileExportSkip'

/** The stored groups that still exist. Anything unreadable means everything is exported. */
export function parseSkipped(stored: string | null): ExportGroup[] {
  try {
    const saved: unknown = JSON.parse(stored ?? '[]')
    return Array.isArray(saved) ? EXPORT_GROUPS.map((g) => g.key).filter((k) => saved.includes(k)) : []
  } catch {
    return []
  }
}

export function skippedTypes(skipped: ExportGroup[]): BundleEntryType[] {
  return EXPORT_GROUPS.filter((g) => skipped.includes(g.key)).flatMap((g) => [...g.types])
}

function readStored(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

/** The unticked groups, remembered between exports. */
export const exportSkippedSignal = signal<ExportGroup[]>(parseSkipped(readStored()))

effect(() => {
  const skipped = JSON.stringify(exportSkippedSignal.value)
  try {
    localStorage.setItem(STORAGE_KEY, skipped)
  } catch {
    // Storage can be unavailable; the choice still applies for this session.
  }
})

export function toggleExportGroup(key: ExportGroup, on: boolean) {
  const rest = exportSkippedSignal.value.filter((k) => k !== key)
  exportSkippedSignal.value = on ? rest : [...rest, key]
}
