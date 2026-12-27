import type { OutdatedPackage, Service, VulnResult } from './api'

export interface DashboardUpdates {
  /** Everything outdated that isn't snoozed or held back, as the sidebar badge counts it. */
  visible: OutdatedPackage[]
  /** Whether Upgrade all has anything to do: brew skips pinned packages. */
  canUpgrade: boolean
}

export function dashboardUpdates(
  items: OutdatedPackage[],
  isSnoozed: (name: string, isCask: boolean) => boolean
): DashboardUpdates {
  const visible = items.filter((p) => !isSnoozed(p.name, p.isCask) && !p.heldDays)
  return { visible, canUpgrade: visible.some((p) => !p.pinned) }
}

/**
 * How many packages have open vulnerabilities. Null when that isn't known:
 * before a scan, or when nothing was found but some packages couldn't be
 * checked, since 0 would read as all clear.
 */
export function vulnerableCount(results: VulnResult[] | null): number | null {
  if (!results) return null
  const affected = results.filter((r) => r.open.length > 0).length
  return affected === 0 && results.some((r) => r.error) ? null : affected
}

export function serviceCounts(services: Service[]) {
  return {
    running: services.filter((s) => s.running).length,
    failed: services.filter((s) => s.status.toLowerCase() === 'error').length,
  }
}
