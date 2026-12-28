import { useTranslation } from 'react-i18next'
import CommandText from './CommandText'
import RunningAppsList from './RunningAppsList'
import type { RunningApp } from '../lib/api'

export interface ConfirmCheckbox {
  label: string
  defaultChecked?: boolean
  /** Confirming is only possible once this is ticked. */
  required?: boolean
}

export interface ConfirmOptions {
  title: string
  body?: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  checkboxes?: ConfirmCheckbox[]
  /**
   * Apps that are open right now and that this change would replace. They are
   * listed, and the buttons become "Quit them first" and "I'll quit them myself"
   * (and the result says which). Leave it out, or empty, for a plain confirm.
   */
  apps?: RunningApp[]
}

export interface ConfirmResult {
  ok: boolean
  checked: boolean[]
  /** Set when apps were listed: whether the person asked mead to quit them first. */
  quit?: boolean
}

interface Props {
  options: ConfirmOptions
  checked: boolean[]
  onToggle: (index: number, on: boolean) => void
  onClose: (ok: boolean, quit?: boolean) => void
}

/** The inside of the confirm dialog, apart from the dialog itself, so it can be shown on its own. */
export default function ConfirmBox({ options, checked, onToggle, onClose }: Props) {
  const { t } = useTranslation()
  const apps = options.apps ?? []
  const blocked = options.checkboxes?.some((cb, i) => cb.required && !checked[i])
  const tone = options.danger ? 'btn-error' : 'btn-primary'
  return (
    <div className="modal-box">
      <h3 id="confirm-dialog-title" className="font-bold text-lg">
        <CommandText text={options.title} />
      </h3>
      {options.body && (
        <p className="py-3 text-sm text-base-content/70 whitespace-pre-line wrap-anywhere max-h-80 overflow-y-auto">
          <CommandText text={options.body} />
        </p>
      )}
      {apps.length > 0 && <RunningAppsList apps={apps} />}
      {options.checkboxes?.map((cb, i) => (
        <label key={i} className="label cursor-pointer justify-start gap-2 mt-1">
          <input
            type="checkbox"
            className="checkbox checkbox-sm"
            checked={checked[i] ?? false}
            onChange={(e) => onToggle(i, e.currentTarget.checked)}
          />
          <span className="text-base-content text-sm whitespace-normal">{cb.label}</span>
        </label>
      ))}
      <div className="modal-action flex-wrap">
        <button type="button" className="btn" onClick={() => onClose(false)}>
          {options.cancelLabel ?? t('confirmDialog.cancel')}
        </button>
        {apps.length > 0 ? (
          <>
            <button
              type="button"
              className="btn"
              data-guide="running-apps-keep"
              disabled={blocked}
              onClick={() => onClose(true, false)}
            >
              {t('runningApps.quitMyself')}
            </button>
            <button
              type="button"
              className={`btn ${tone}`}
              data-guide="running-apps-quit"
              disabled={blocked}
              onClick={() => onClose(true, true)}
            >
              {t('runningApps.quitFirst')}
            </button>
          </>
        ) : (
          <button type="button" className={`btn ${tone}`} disabled={blocked} onClick={() => onClose(true)}>
            {options.confirmLabel ?? t('confirmDialog.confirm')}
          </button>
        )}
      </div>
    </div>
  )
}
