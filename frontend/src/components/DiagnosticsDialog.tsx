import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { useId } from 'preact/hooks'
import { useTranslation } from 'react-i18next'
import { api, type DiagnosticsReport } from '../lib/api'
import { copyToClipboard } from '../lib/clipboard'
import { useModalDialog } from '../lib/useModalDialog'
import { HoldToolbar } from '../context/ToolbarSignal'
import { CheckIcon, CopyIcon, ExternalLinkIcon } from './Icons'
import ExternalLink from './ExternalLink'
import ErrorAlert from './ErrorAlert'

/**
 * The text for a Homebrew bug report, in a preview before anything is copied. mead builds it on this Mac
 * (internal/diagnostics) and takes out the user's name, home folder, Mac name, email addresses and tokens.
 * Copy puts it on the clipboard. "Open a Homebrew issue" only opens Homebrew's issue form in the browser:
 * nothing is pasted into it and nothing is uploaded. `jobId` adds a failed job's command and output.
 */
export default function DiagnosticsDialog({ jobId = '', onClose }: { jobId?: string; onClose: () => void }) {
  const { t } = useTranslation()
  const uid = useId()
  const report = useSignal<DiagnosticsReport | null>(null)
  const error = useSignal<string | null>(null)
  const copied = useSignal<'idle' | 'yes' | 'no'>('idle')
  const { ref: dialogRef, onCancel } = useModalDialog(onClose)

  useSignalEffect(() =>
    untracked(() => {
      api
        .diagnostics(jobId)
        .then((r) => (report.value = r))
        .catch((e) => (error.value = String(e)))
    })
  )

  async function copy() {
    if (!report.value) return
    const ok = await copyToClipboard(report.value.text)
    copied.value = ok ? 'yes' : 'no'
    if (ok) setTimeout(() => (copied.value = 'idle'), 2500)
  }

  const r = report.value
  return (
    <dialog className="modal" ref={dialogRef} onCancel={onCancel} aria-labelledby={`${uid}-title`}>
      <HoldToolbar />
      <div className="modal-box max-w-3xl flex flex-col max-h-[90vh]">
        <h3 id={`${uid}-title`} className="font-bold text-lg">
          {t('diagnostics.title')}
        </h3>
        <p className="text-sm text-base-content/70 pt-1">{t('diagnostics.intro')}</p>
        <p className="text-sm text-base-content/70 pt-1">{t('diagnostics.nothingSent')}</p>

        <div className="mt-3 min-h-0 flex-1 flex flex-col" aria-live="polite">
          {error.value ? (
            <ErrorAlert title={t('diagnostics.failed')} message={error.value} className="text-sm" bee={false} />
          ) : !r ? (
            <p role="status" className="flex items-center gap-2 text-sm text-base-content/70">
              <span className="loading loading-spinner loading-sm" />
              {t('diagnostics.gathering')}
            </p>
          ) : (
            <pre
              data-testid="diagnostics-text"
              tabIndex={0}
              role="region"
              aria-label={t('diagnostics.previewLabel')}
              className="bg-floor border border-base-300 rounded-box p-3 text-xs font-mono whitespace-pre-wrap break-words overflow-auto min-h-40 max-h-[50vh]"
            >
              {r.text}
            </pre>
          )}
        </div>

        <div className="modal-action items-center flex-wrap">
          {copied.value === 'no' && (
            <span role="alert" className="text-error text-sm mr-auto">
              {t('diagnostics.copyFailed')}
            </span>
          )}
          <button type="button" className="btn" onClick={onClose}>
            {t('common.close')}
          </button>
          <ExternalLink
            href={r?.issueUrl ?? 'https://github.com/Homebrew/brew/issues/new/choose'}
            className="btn"
            aria-label={t('diagnostics.openIssueLabel')}
          >
            {t('diagnostics.openIssue')}
            <ExternalLinkIcon className="size-3.5" />
          </ExternalLink>
          <button type="button" className="btn btn-primary" disabled={!r} onClick={() => void copy()}>
            {copied.value === 'yes' ? <CheckIcon className="size-4" /> : <CopyIcon className="size-4" />}
            <span aria-live="polite">{copied.value === 'yes' ? t('diagnostics.copied') : t('diagnostics.copy')}</span>
          </button>
        </div>
      </div>
    </dialog>
  )
}
