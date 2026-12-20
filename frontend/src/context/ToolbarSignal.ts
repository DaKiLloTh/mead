import { computed, signal, untracked, useSignalEffect } from '@preact/signals'

const openDialogs = signal(0)

/** Whether the page is showing a dialog, which turns the window's toolbar buttons off. */
export const dialogOpenSignal = computed(() => openDialogs.value > 0)

/**
 * Render inside a dialog while it's open. macOS draws the window's toolbar over
 * the page, so a dialog can't cover its buttons.
 */
export function HoldToolbar() {
  useSignalEffect(() => {
    untracked(() => openDialogs.value++)
    return () => {
      openDialogs.value--
    }
  })
  return null
}
