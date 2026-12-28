import { signal } from '@preact/signals'
import { api, type SetupReport } from '../lib/api'

/** The latest setup check, or null before the first one finishes. */
export const setupReportSignal = signal<SetupReport | null>(null)
/** An error from the last check, or null. */
export const setupErrorSignal = signal<string | null>(null)
/** True while a check runs. */
export const setupLoadingSignal = signal(false)
/** Whether the first-run checklist dialog is open. */
export const setupChecklistOpenSignal = signal(false)

let inFlight: Promise<void> | null = null

/** Runs the setup check and keeps the answer. Calls made while one is running share it. */
export function loadSetup(): Promise<void> {
  if (inFlight) return inFlight
  setupLoadingSignal.value = true
  inFlight = api
    .setupCheck()
    .then((r) => {
      setupReportSignal.value = r
      setupErrorSignal.value = null
    })
    .catch((e) => {
      setupErrorSignal.value = String(e)
    })
    .finally(() => {
      setupLoadingSignal.value = false
      inFlight = null
    })
  return inFlight
}

/**
 * At app start: if the checklist was never shown, runs the checks and opens it
 * when something needs a look. If everything is fine nothing is shown, and it
 * is tried again at the next start until it has been shown once.
 */
export async function startSetupChecklist() {
  try {
    if (await api.setupChecklistSeen()) return
    await loadSetup()
    if ((setupReportSignal.value?.attention ?? 0) > 0) setupChecklistOpenSignal.value = true
  } catch (e) {
    console.error('Failed to check whether to show the setup checklist:', e)
  }
}

/** Opens the checklist from anywhere, checking first if there is no answer yet. */
export function openSetupChecklist() {
  setupChecklistOpenSignal.value = true
  if (!setupReportSignal.peek()) void loadSetup()
}

/** Closes the checklist and remembers it was shown. */
export function closeSetupChecklist() {
  setupChecklistOpenSignal.value = false
  api.markSetupChecklistSeen().catch((e) => console.error('Failed to save the setup checklist:', e))
}
