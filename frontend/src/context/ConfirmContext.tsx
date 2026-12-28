import { signal, useComputed } from '@preact/signals'
import DialogBackdrop from '../components/DialogBackdrop'
import { useModalDialog } from '../lib/useModalDialog'
import { HoldToolbar } from './ToolbarSignal'
import ConfirmBox, { type ConfirmOptions, type ConfirmResult } from '../components/ConfirmBox'

interface PendingConfirm extends ConfirmOptions {
  resolve: (result: ConfirmResult) => void
}

// Module-level signal store for the single pending confirmation. confirm()
// opens the dialog and resolves when the user picks; <ConfirmDialog />,
// rendered once in App, draws it. The file keeps its old name so
// .storybook/main.ts can keep aliasing it to the inert mock.
const pending = signal<PendingConfirm | null>(null)
const checked = signal<boolean[]>([])

export function confirm(opts: ConfirmOptions): Promise<ConfirmResult> {
  checked.value = (opts.checkboxes ?? []).map((c) => c.defaultChecked ?? false)
  return new Promise<ConfirmResult>((resolve) => {
    pending.value = { ...opts, resolve }
  })
}

function close(ok: boolean, quit?: boolean) {
  const result: ConfirmResult = { ok, checked: checked.value }
  if (quit !== undefined) result.quit = quit
  pending.value?.resolve(result)
  pending.value = null
}

export function useConfirm() {
  return confirm
}

export function ConfirmDialog() {
  const isOpen = useComputed(() => pending.value !== null)
  const { ref: dialogRef, onCancel } = useModalDialog(() => close(false), isOpen)
  return (
    <dialog className="modal" ref={dialogRef} onCancel={onCancel} aria-labelledby="confirm-dialog-title">
      {pending.value && <HoldToolbar />}
      {pending.value && (
        <ConfirmBox
          options={pending.value}
          checked={checked.value}
          onToggle={(i, on) => {
            const next = [...checked.value]
            next[i] = on
            checked.value = next
          }}
          onClose={close}
        />
      )}
      <DialogBackdrop onClose={() => close(false)} />
    </dialog>
  )
}
