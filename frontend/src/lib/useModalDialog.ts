import { untracked, useSignal, useSignalEffect, type ReadonlySignal } from '@preact/signals'
import { useSignalRef } from '@preact/signals/utils'

/**
 * Opens a <dialog> with showModal(), so the browser traps focus inside it,
 * makes the page behind it inert and closes it on Escape.
 *
 * Pass `open` for a dialog that stays mounted (it opens and closes as the
 * signal changes), or leave it out for one that is open while it is mounted.
 * Escape fires `cancel`: hand the returned `onCancel` to the dialog so the
 * caller closes it, instead of the browser closing it behind the app's back.
 *
 * Focus goes back to whatever had it when the dialog opened, once the dialog
 * closes or unmounts.
 */
export function useModalDialog(onClose: () => void, open?: ReadonlySignal<boolean>) {
  const ref = useSignalRef<HTMLDialogElement | null>(null)
  const opener = useSignal<HTMLElement | null>(null)
  const restoreFocus = () => {
    const el = opener.peek()
    opener.value = null
    if (el?.isConnected && el !== document.body) el.focus()
  }
  // Unmounting closes the dialog too. Wait a tick so the page is no longer inert.
  useSignalEffect(() => () => queueMicrotask(restoreFocus))
  useSignalEffect(() => {
    const el = ref.value
    const wanted = open ? open.value : true
    untracked(() => {
      if (!el?.isConnected) return
      if (wanted && !el.open) {
        opener.value = document.activeElement instanceof HTMLElement ? document.activeElement : null
        el.showModal()
      } else if (!wanted && el.open) {
        el.close()
        restoreFocus()
      }
    })
  })
  const onCancel = (e: Event) => {
    e.preventDefault()
    onClose()
  }
  return { ref, onCancel }
}
