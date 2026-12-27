import { useTranslation } from 'react-i18next'

/**
 * The click-outside-to-close layer of a daisyUI modal. It is a button only so a
 * click closes the dialog: keyboard users close with Escape or the dialog's own
 * buttons, so it stays out of the tab order and out of the accessibility tree.
 */
export default function DialogBackdrop({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  return (
    <form method="dialog" className="modal-backdrop">
      <button type="submit" tabIndex={-1} aria-hidden="true" onClick={onClose}>
        {t('common.close')}
      </button>
    </form>
  )
}
