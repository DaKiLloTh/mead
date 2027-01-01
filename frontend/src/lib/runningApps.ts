import type { ConfirmOptions, ConfirmResult } from '../components/ConfirmBox'
import type { QuitResult, RunningApp } from './api'

export interface RunningDeps {
  confirm: (options: ConfirmOptions) => Promise<ConfirmResult>
  /** Asks the app to quit the open apps of these casks. */
  quit: (casks: string[]) => Promise<QuitResult>
  /** The confirm shown when an app didn't quit, given the names of the ones still open. */
  stillOpen: (names: string[]) => ConfirmOptions
}

/** The casks of some apps, each once. */
export function casksOf(apps: RunningApp[]): string[] {
  return [...new Set(apps.map((a) => a.cask))]
}

/**
 * Looks for open apps, and returns none when that can't be found out: the
 * question is a courtesy, and must never stop an upgrade or removal.
 */
export async function findOpenApps(find: () => Promise<RunningApp[] | null>): Promise<RunningApp[]> {
  try {
    return (await find()) ?? []
  } catch {
    return []
  }
}

/**
 * Carries out what the person chose in a confirm that listed open apps. "I'll
 * quit them myself" goes ahead. "Quit them first" asks the apps to quit, and if
 * one is still open after a few seconds (an app asking to save, say) asks whether
 * to go ahead anyway. Returns whether to go ahead.
 */
export async function settleOpenApps(deps: RunningDeps, apps: RunningApp[], result: ConfirmResult): Promise<boolean> {
  if (!result.ok) return false
  if (!result.quit) return true
  let stillOpen: RunningApp[]
  try {
    stillOpen = (await deps.quit(casksOf(apps))).stillOpen ?? []
  } catch {
    // It couldn't ask (or an app refused to go): treat every app as still open.
    stillOpen = apps
  }
  if (stillOpen.length === 0) return true
  return (await deps.confirm(deps.stillOpen([...new Set(stillOpen.map((a) => a.name))]))).ok
}

export interface RunningPrompt {
  title: string
  body?: string
  danger?: boolean
}

/**
 * The question before a change to casks whose apps may be open. When nothing is
 * open it asks nothing and returns true. Otherwise it lists the open apps and
 * offers to quit them, and returns whether to go ahead.
 */
export async function askBeforeChange(
  deps: RunningDeps,
  find: () => Promise<RunningApp[] | null>,
  prompt: RunningPrompt
): Promise<boolean> {
  const apps = await findOpenApps(find)
  if (apps.length === 0) return true
  const result = await deps.confirm({ ...prompt, apps })
  return settleOpenApps(deps, apps, result)
}
