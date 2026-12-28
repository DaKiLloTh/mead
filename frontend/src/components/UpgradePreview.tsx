import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import DialogBackdrop from './DialogBackdrop'
import { useTranslation } from 'react-i18next'
import { api, type Greedy, type PlannedUpgrade, type UpgradePlan } from '../lib/api'
import ErrorAlert from './ErrorAlert'
import LoadingRow from './LoadingRow'
import { HoldToolbar } from '../context/ToolbarSignal'
import { useModalDialog } from '../lib/useModalDialog'

interface Props {
  greedy: Greedy
  onClose: () => void
  onUpgrade: () => void
}

function PlanTable({ items }: { items: PlannedUpgrade[] }) {
  const { t } = useTranslation()
  return (
    <table className="table table-sm table-fixed">
      <colgroup>
        <col />
        <col />
        <col className="w-24" />
      </colgroup>
      <tbody>
        {items.map((p) => (
          <tr key={`${p.name} ${p.to}`}>
            <td className="font-medium break-all">
              {p.name}
              {p.snoozed && (
                <span className="badge badge-warning badge-sm ml-2 whitespace-nowrap">
                  {t('updates.previewSnoozed')}
                </span>
              )}
            </td>
            <td className="font-mono text-xs break-all">
              {p.from && `${p.from} → `}
              <span className="text-warning">{p.to}</span>
            </td>
            <td className="font-mono text-xs text-right whitespace-nowrap text-base-content/60">{p.size}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** Shows what Upgrade all would change. Mounted only while it's open. */
export default function UpgradePreview({ greedy, onClose, onUpgrade }: Props) {
  const { t } = useTranslation()
  const plan = useSignal<UpgradePlan | null>(null)
  const error = useSignal<string | null>(null)

  useSignalEffect(() => {
    let open = true
    untracked(() => {
      api
        .previewUpgradeAll(greedy)
        .then((v) => open && (plan.value = v))
        .catch((e) => open && (error.value = String(e)))
    })
    return () => {
      open = false
      if (!plan.peek() && !error.peek()) void api.cancelUpgradePreview()
    }
  })

  const p = plan.value
  const { ref: dialogRef, onCancel } = useModalDialog(onClose)
  return (
    <dialog className="modal" ref={dialogRef} onCancel={onCancel} aria-labelledby="upgrade-preview-title">
      <HoldToolbar />
      <div className="modal-box max-w-2xl flex flex-col">
        <h3 id="upgrade-preview-title" className="font-bold text-lg">
          {t('updates.previewTitle')}
        </h3>
        <div className="py-3 overflow-y-auto">
          {error.value ? (
            <ErrorAlert title={t('updates.previewError')} message={error.value} bee={false} />
          ) : !p ? (
            <LoadingRow bee={false}>{t('updates.previewWorking')}</LoadingRow>
          ) : p.raw ? (
            <>
              <p className="text-sm text-base-content/70 mb-2">{t('updates.previewRaw')}</p>
              <pre className="text-xs bg-base-200 border border-base-300 rounded-box p-3 whitespace-pre-wrap">
                {p.raw}
              </pre>
            </>
          ) : (
            <>
              <PlanTable items={p.packages} />
              {p.needed.length > 0 && (
                <>
                  <h4 className="font-semibold text-sm mt-4 mb-1">{t('updates.previewNeeded')}</h4>
                  <PlanTable items={p.needed} />
                </>
              )}
            </>
          )}
        </div>
        <div className="modal-action items-center mt-2">
          {p?.download && (
            <span className="text-sm text-base-content/70 mr-auto">
              {t('updates.previewDownload', { size: p.download })}
            </span>
          )}
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            data-guide="upgrade-preview-confirm"
            type="button"
            className="btn btn-primary"
            disabled={!p}
            onClick={onUpgrade}
          >
            {t('common.upgrade')}
          </button>
        </div>
      </div>
      <DialogBackdrop onClose={onClose} />
    </dialog>
  )
}
