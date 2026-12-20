import type { OutdatedPackage, VulnResult, Vulnerability } from './api'

export type VulnUpgrade =
  | { state: 'available' | 'snoozed' | 'pinned'; name: string; version: string }
  // The outdated list loaded and this package isn't on it.
  | { state: 'none' }
  // The outdated list hasn't loaded, so there's no telling.
  | { state: 'unknown' }

/**
 * Whether a scanned package can be upgraded. `brew outdated` gives tap
 * formulae their full name ("hashicorp/tap/terraform"), scan results the short
 * one, so `name` is the one to pass to brew. brew refuses to upgrade a pinned
 * package.
 */
export function vulnUpgrade(
  result: VulnResult,
  outdated: OutdatedPackage[] | null,
  isSnoozed: (name: string) => boolean
): VulnUpgrade {
  if (!outdated) return { state: 'unknown' }
  const found = outdated.find((p) => !p.isCask && (p.name === result.name || p.name.endsWith(`/${result.name}`)))
  if (!found) return { state: 'none' }
  const state = found.pinned ? 'pinned' : isSnoozed(found.name) ? 'snoozed' : 'available'
  return { state, name: found.name, version: found.currentVersion }
}

/**
 * Puts a second scan's results in place of the first's. A package that
 * couldn't be checked again keeps its old result, as dropping it would look
 * like it had been fixed.
 */
export function mergeRescan(before: VulnResult[], after: VulnResult[]): VulnResult[] {
  const checked = new Map(after.filter((r) => !r.error && !r.skipped).map((r) => [r.name, r]))
  return before.map((r) => checked.get(r.name) ?? r)
}

/** Packages with open vulnerabilities before that have none now. */
export function clearedPackages(before: VulnResult[], now: VulnResult[]): string[] {
  const clear = new Set(now.filter((r) => r.open.length === 0).map((r) => r.name))
  return before.filter((r) => r.open.length > 0 && clear.has(r.name)).map((r) => r.name)
}

const SEVERITIES = ['critical', 'high', 'medium', 'low']

function severityRank(v: Vulnerability) {
  const i = SEVERITIES.indexOf(v.severity)
  return i === -1 ? SEVERITIES.length : i
}

/** Worst first, so the ones hidden behind "more" are never the worst. */
export function bySeverity(vulns: Vulnerability[]): Vulnerability[] {
  return [...vulns].sort((a, b) => severityRank(a) - severityRank(b))
}

const STATES: VulnUpgrade['state'][] = ['available', 'snoozed', 'pinned']

/** Packages that can be upgraded first, then by their worst vulnerability. */
export function compareAffected(
  a: { open: Vulnerability[]; upgrade: VulnUpgrade },
  b: { open: Vulnerability[]; upgrade: VulnUpgrade }
): number {
  const state = (u: VulnUpgrade) => (STATES.includes(u.state) ? STATES.indexOf(u.state) : STATES.length)
  const worst = (open: Vulnerability[]) => Math.min(...open.map(severityRank))
  return state(a.upgrade) - state(b.upgrade) || worst(a.open) - worst(b.open)
}
