import { untracked, useSignalEffect } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import {
  closeSetupChecklist,
  loadSetup,
  setupChecklistOpenSignal,
  setupErrorSignal,
  setupLoadingSignal,
  setupReportSignal,
} from '../context/SetupSignal'
import { HoldToolbar } from '../context/ToolbarSignal'
import { useModalDialog } from '../lib/useModalDialog'
import DialogBackdrop from './DialogBackdrop'
import ErrorAlert from './ErrorAlert'
import PixelBee from './PixelBee'
import { SetupFindings } from './SetupChecks'

/**
 * The first-run checklist: shown once, when the setup checks find something
 * to look at, such as no Homebrew, an account that isn't an administrator, a
 * custom prefix or a shell that doesn't know about Homebrew. Closing it
 * remembers that it was shown. Maintenance > Doctor keeps the same checks.
 */
export default function SetupChecklist() {
  return setupChecklistOpenSignal.value ? <Checklist /> : null
}

function Checklist() {
  const { t } = useTranslation()
  const { ref, onCancel } = useModalDialog(closeSetupChecklist)
  // Opened with no answer yet: ask.
  useSignalEffect(() =>
    untracked(() => {
      if (!setupReportSignal.peek()) void loadSetup()
    })
  )
  const report = setupReportSignal.value
  const loading = setupLoadingSignal.value
  const error = setupErrorSignal.value
  return (
    <dialog ref={ref} className="modal" onCancel={onCancel} aria-labelledby="setup-checklist-title">
      <HoldToolbar />
      <div className="modal-box max-w-2xl space-y-4">
        <div className="flex items-start gap-3">
          <PixelBee still scale={3} />
          <div>
            <h2 id="setup-checklist-title" className="font-bold text-lg">
              {t('setup.checklistTitle')}
            </h2>
            <p className="text-sm text-base-content/70">{t('setup.intro')}</p>
          </div>
        </div>
        {error && <ErrorAlert title={t('setup.errorTitle')} message={error} className="text-sm" bee={false} />}
        {!report && loading && (
          <p role="status" className="text-sm text-base-content/70">
            {t('setup.checking')}
          </p>
        )}
        {report && <SetupFindings report={report} />}
        <div className="modal-action">
          <button type="button" className="btn" disabled={loading} onClick={() => void loadSetup()}>
            {loading ? t('setup.checking') : t('setup.checkAgain')}
          </button>
          <button type="button" className="btn btn-primary" onClick={closeSetupChecklist}>
            {t('setup.close')}
          </button>
        </div>
      </div>
      <DialogBackdrop onClose={closeSetupChecklist} />
    </dialog>
  )
}
