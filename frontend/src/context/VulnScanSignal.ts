import { signal } from '@preact/signals'
import { api, type VulnResult } from '../lib/api'
import { clearedPackages, mergeRescan } from '../lib/vulnUpgrades'
import { bump } from './RefreshSignal'

interface VulnScanState {
  results: VulnResult[] | null
  /** What's running: a full scan, an upgrade, or the scan after an upgrade. */
  busy: 'scan' | 'upgrade' | 'rescan' | null
  /** Packages the last upgrade left with no known vulnerabilities. */
  cleared: string[]
  /** Why the scan after an upgrade couldn't check everything. */
  rescanError: string | null
}

export const initialVulnScanState: VulnScanState = { results: null, busy: null, cleared: [], rescanError: null }

/**
 * The Security page's vulnerability scan. It's shared state so the results,
 * and an upgrade started from them, are still there after visiting another
 * page.
 */
export const vulnScanSignal = signal<VulnScanState>(initialVulnScanState)

const update = (change: Partial<VulnScanState>) => (vulnScanSignal.value = { ...vulnScanSignal.value, ...change })

export async function scanVulnerabilities() {
  update({ busy: 'scan' })
  try {
    update({ results: await api.scanVulnerabilities(), cleared: [], rescanError: null })
  } finally {
    update({ busy: null })
  }
}

/**
 * Upgrades formulae from the results, then scans every vulnerable package
 * again: upgrading one can upgrade others, and a failed upgrade may still have
 * got through some of them.
 */
export async function upgradeVulnerable(
  names: string[],
  runAction: (action: () => Promise<string>) => Promise<unknown>
) {
  const before = vulnScanSignal.value.results ?? []
  update({ busy: 'upgrade', cleared: [], rescanError: null })
  try {
    await runAction(() => api.upgradeFormulae(names))
    bump()
    update({ busy: 'rescan' })
    const again = await api.rescanVulnerabilities(before.filter((r) => r.open.length > 0).map((r) => r.name))
    const results = mergeRescan(before, again)
    const errors = [...new Set(again.map((r) => r.error).filter(Boolean))]
    update({ results, cleared: clearedPackages(before, results), rescanError: errors.join('\n') || null })
  } catch (e) {
    update({ rescanError: String(e) })
  } finally {
    update({ busy: null })
  }
}
