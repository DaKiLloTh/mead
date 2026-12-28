import { signal, useComputed } from '@preact/signals'
import DialogBackdrop from '../components/DialogBackdrop'
import { useTranslation } from 'react-i18next'
import { useModalDialog } from '../lib/useModalDialog'
import { HoldToolbar } from './ToolbarSignal'
import CommandText from '../components/CommandText'

interface ConfirmCheckbox {
  label: string
  defaultChecked?: boolean
  /** Confirming is only possible once this is ticked. */
  required?: boolean
}

interface ConfirmOptions {
  title: string
  body?: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  checkboxes?: ConfirmCheckbox[]
}

interface ConfirmResult {
  ok: boolean
  checked: boolean[]
}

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

function close(ok: boolean) {
  pending.value?.resolve({ ok, checked: checked.value })
  pending.value = null
}

export function useConfirm() {
  return confirm
}

export function ConfirmDialog() {
  const { t } = useTranslation()
  const isOpen = useComputed(() => pending.value !== null)
  const { ref: dialogRef, onCancel } = useModalDialog(() => close(false), isOpen)
  return (
    <dialog className="modal" ref={dialogRef} onCancel={onCancel} aria-labelledby="confirm-dialog-title">
      {pending.value && <HoldToolbar />}
      <div className="modal-box">
        <h3 id="confirm-dialog-title" className="font-bold text-lg">
          {pending.value && <CommandText text={pending.value.title} />}
        </h3>
        {pending.value?.body && (
          <p className="py-3 text-sm text-base-content/70 whitespace-pre-line wrap-anywhere max-h-80 overflow-y-auto">
            <CommandText text={pending.value.body} />
          </p>
        )}
        {pending.value?.checkboxes?.map((cb, i) => (
          <label key={i} className="label cursor-pointer justify-start gap-2 mt-1">
            <input
              type="checkbox"
              className="checkbox checkbox-sm"
              checked={checked.value[i] ?? false}
              onChange={(e) => {
                const next = [...checked.value]
                next[i] = e.currentTarget.checked
                checked.value = next
              }}
            />
            <span className="text-base-content text-sm whitespace-normal">{cb.label}</span>
          </label>
        ))}
        <div className="modal-action">
          <button type="button" className="btn" onClick={() => close(false)}>
            {pending.value?.cancelLabel ?? t('confirmDialog.cancel')}
          </button>
          <button
            type="button"
            className={`btn ${pending.value?.danger ? 'btn-error' : 'btn-primary'}`}
            disabled={pending.value?.checkboxes?.some((cb, i) => cb.required && !checked.value[i])}
            onClick={() => close(true)}
          >
            {pending.value?.confirmLabel ?? t('confirmDialog.confirm')}
          </button>
        </div>
      </div>
      <DialogBackdrop onClose={() => close(false)} />
    </dialog>
  )
}
