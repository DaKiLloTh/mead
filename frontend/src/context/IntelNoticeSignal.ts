import { signal } from '@preact/signals'
import { api } from '../lib/api'

/** Whether to show the notice that Homebrew is ending support for Intel Macs. */
export const intelNoticeSignal = signal(false)

/** Asks the backend once at app start. A failure just leaves the notice hidden. */
export function startIntelNoticeLoad() {
  api
    .intelNotice()
    .then((show) => (intelNoticeSignal.value = show))
    .catch((e) => console.error('Failed to check for the Intel Mac notice:', e))
}

/** Hides the notice now and remembers that in mead's settings. */
export function dismissIntelNotice() {
  intelNoticeSignal.value = false
  api.dismissIntelNotice().catch((e) => console.error('Failed to save the Intel Mac notice dismissal:', e))
}
