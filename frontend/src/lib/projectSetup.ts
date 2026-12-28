import type { InstallPreview, InstallPreviewItem, ProjectItem } from './api'

/** The preview's line for a formula, if it is in it. */
export function previewItemFor(preview: InstallPreview | null, formula: string): InstallPreviewItem | null {
  if (!preview || !formula) return null
  return preview.items.find((i) => !i.isCask && (i.name === formula || i.fullName === formula)) ?? null
}

/** The files a tool is asked for by, each once, in the order they were found. */
export function sourceFiles(item: ProjectItem): string[] {
  return [...new Set(item.sources.map((s) => s.file))]
}

/** Names the card lists for the ones in the plan, up to a few, for a note that says "and N more". */
export function shortList(names: string[], max = 6): { shown: string[]; more: number } {
  return { shown: names.slice(0, max), more: Math.max(0, names.length - max) }
}

/** What a skipped file's reason is called in the translations. */
export function skipReasonKey(reason: string): string {
  return ['secret', 'tooLarge', 'notFile', 'limit'].includes(reason) ? reason : 'notFile'
}

/** Whether the plan has anything the person can act on. */
export function hasWork(items: ProjectItem[]): boolean {
  return items.some((i) => i.formula !== '' && (i.status === 'install' || i.status === 'mismatch'))
}
