import type { InstallOption, InstallPreview, InstallPreviewItem } from './api'

/** Options that compile the package on this Mac. */
const BUILDS = ['build-from-source', 'head']

/** The option that has to be confirmed twice. */
export const IGNORE_DEPENDENCIES = 'ignore-dependencies'

/** What decides which options are offered for one package. */
export interface OptionContext {
  /** brew info says the formula has a HEAD version. */
  hasHead: boolean
  /** Homebrew's trust in the tap the package comes from. */
  trust: string
}

/**
 * HEAD builds code from the project's repository, so it is only offered for a
 * formula that has one, from a tap Homebrew trusts.
 */
export function headOffered(ctx: OptionContext): boolean {
  return ctx.hasHead && (ctx.trust === 'official' || ctx.trust === 'trusted')
}

/** True when a HEAD version exists but its tap isn't trusted, so the screen can say why it's missing. */
export function headWithheld(ctx: OptionContext): boolean {
  return ctx.hasHead && !headOffered(ctx)
}

/** The options to show for this package. */
export function visibleOptions(choices: InstallOption[], ctx: OptionContext): InstallOption[] {
  return choices.filter((o) => !o.needsHead || headOffered(ctx))
}

/** What is chosen, without anything that isn't offered for this package. */
export function chosenOf(ids: string[], shown: InstallOption[]): string[] {
  return shown.filter((o) => ids.includes(o.id)).map((o) => o.id)
}

/** The chosen options after turning one on or off. Turning one on turns off what brew refuses with it. */
export function toggled(ids: string[], option: InstallOption, on: boolean): string[] {
  const rest = ids.filter((id) => id !== option.id && !(on && option.conflicts?.includes(id)))
  return on ? [...rest, option.id] : rest
}

/** True when the choice compiles software on this Mac. */
export function compiles(ids: string[]): boolean {
  return ids.some((id) => BUILDS.includes(id))
}

/** True when the choice needs the extra confirm before it can run. */
export function needsAcknowledgement(ids: string[]): boolean {
  return ids.includes(IGNORE_DEPENDENCIES)
}

const sizeNote = 'it is built from source, so there is no bottle to measure'

/**
 * The preview as it is when the requested package is built from source: that
 * one has no bottle, so it has no size. Its dependencies still come as
 * bottles. Totals count only the sizes that are known, as the Go ones do.
 */
export function withSourceBuild(preview: InstallPreview, ids: string[]): InstallPreview {
  if (!compiles(ids)) return preview
  const items = preview.items.map((it): InstallPreviewItem => {
    if (!it.requested || it.isCask || it.alreadyInstalled || it.error) return it
    const reason = ids.includes('head')
      ? `you chose HEAD, which is built from source, so ${sizeNote}`
      : `you chose to build it from source, so ${sizeNote}`
    return {
      ...it,
      build: 'source',
      buildReason: reason,
      download: { known: false, bytes: 0, reason },
      disk: { known: false, bytes: 0, reason },
      attestation: { state: 'unknown', reason: 'there is no bottle to attest' },
    }
  })
  return { ...preview, items, download: totals(items, (i) => i.download), onDisk: totals(items, (i) => i.disk) }
}

function totals(items: InstallPreviewItem[], pick: (i: InstallPreviewItem) => InstallPreviewItem['download']) {
  let bytes = 0
  let known = 0
  let unknown = 0
  for (const it of items) {
    if (it.alreadyInstalled) continue
    const b = pick(it)
    if (b.known) {
      bytes += b.bytes
      known++
    } else unknown++
  }
  return { bytes, known, unknown, human: known > 0 ? humanBytes(bytes) : undefined }
}

/** Sizes the way Homebrew and the Finder write them, as Go's HumanBytes does. */
export function humanBytes(n: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let f = n
  let i = 0
  while (f >= 999.95 && i < units.length - 1) {
    f /= 1000
    i++
  }
  if (i === 0) return `${n} B`
  return `${f.toFixed(1).replace(/\.0$/, '')} ${units[i]}`
}
