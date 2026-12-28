import { useSignal } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { CopyIcon } from './Icons'
import DiagnosticsDialog from './DiagnosticsDialog'

/** Opens the bug report preview (DiagnosticsDialog). `jobId` adds a failed job's command and output. */
export default function CopyDiagnosticsButton({
  jobId = '',
  className = 'btn btn-sm',
}: {
  jobId?: string
  className?: string
}) {
  const { t } = useTranslation()
  const open = useSignal(false)
  return (
    <>
      <button type="button" className={className} onClick={() => (open.value = true)}>
        <CopyIcon className="size-4" />
        {t('diagnostics.button')}
      </button>
      {open.value && <DiagnosticsDialog jobId={jobId} onClose={() => (open.value = false)} />}
    </>
  )
}
