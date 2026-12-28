import type { InstallPreviewBytes, InstallPreviewItem, InstallPreviewVulns } from './api'

/** How a badge on a package in the install preview looks. */
export type PreviewBadgeTone = 'warning' | 'error' | 'info' | 'success' | 'neutral'

export interface PreviewBadge {
  /** Stable id, for keys and tests. */
  id: string
  tone: PreviewBadgeTone
  /** Key under installPreview in the translations. */
  label: string
  params?: Record<string, string | number>
  /** What mead found out, for the tooltip. Not translated: it comes from Homebrew and the servers. */
  title?: string
}

/** Vulnerability answers that came after the preview, by package name. */
export type LaterVulns = Partial<Record<string, InstallPreviewVulns>>

/** The item's vulnerabilities, with the later answer from the check if it has come in. */
export function vulnsOf(item: InstallPreviewItem, later: LaterVulns): InstallPreviewVulns {
  if (item.vulns.state !== 'pending') return item.vulns
  return later[item.fullName || item.name] ?? later[item.name] ?? item.vulns
}

/**
 * The badges for one package: what's worth knowing before installing it.
 * Anything that isn't known says so, instead of showing nothing.
 */
export function badgesFor(item: InstallPreviewItem, later: LaterVulns = {}): PreviewBadge[] {
  const out: PreviewBadge[] = []
  if (item.alreadyInstalled || item.error) return out
  if (item.build === 'source') {
    out.push({ id: 'source', tone: 'warning', label: 'badgeSource', title: item.buildReason })
  }
  if (item.trust.state === 'untrusted') {
    out.push({ id: 'untrusted', tone: 'warning', label: 'badgeUntrustedTap', title: item.tap })
  } else if (item.trust.state === 'unknown') {
    out.push({ id: 'trust-unknown', tone: 'neutral', label: 'badgeTrustUnknown', title: item.trust.reason })
  }
  if (item.needsAdmin) {
    out.push({ id: 'admin', tone: 'warning', label: 'badgeAdmin', title: item.adminReason })
  }
  if (!item.isCask) {
    const a = item.attestation
    if (a.state === 'published') out.push({ id: 'attested', tone: 'success', label: 'badgeAttested' })
    else if (a.state === 'none') out.push({ id: 'no-attestation', tone: 'warning', label: 'badgeNoAttestation' })
    else if (item.build !== 'source') {
      out.push({ id: 'attestation-unknown', tone: 'neutral', label: 'badgeAttestationUnknown', title: a.reason })
    }
  }
  const v = vulnsOf(item, later)
  if (v.state === 'pending') {
    out.push({ id: 'vulns-pending', tone: 'neutral', label: 'badgeVulnsChecking' })
  } else if (v.state === 'unknown' && !item.isCask) {
    out.push({ id: 'vulns-unknown', tone: 'neutral', label: 'badgeVulnsUnknown', title: v.reason })
  } else if (v.state === 'checked' && v.open > 0) {
    out.push({
      id: 'vulns',
      tone: 'error',
      label: 'badgeVulns',
      params: { count: v.open },
      title: (v.ids ?? []).join(', '),
    })
  }
  if (item.deprecated) out.push({ id: 'deprecated', tone: 'warning', label: 'badgeDeprecated' })
  if (item.disabled) out.push({ id: 'disabled', tone: 'error', label: 'badgeDisabled' })
  return out
}

/** A size to show: Homebrew's own rounding, or null when it isn't known. */
export function sizeOf(b: InstallPreviewBytes): string | null {
  return b.known ? b.human || String(b.bytes) : null
}

/**
 * A total to show. It says "at least" when some packages have no size, so a
 * partial sum is never read as the whole. Null when nothing has a size.
 */
export function totalOf(total: {
  human?: string
  known: number
  unknown: number
}): { size: string; partial: boolean } | null {
  if (total.known === 0 || !total.human) return null
  return { size: total.human, partial: total.unknown > 0 }
}
