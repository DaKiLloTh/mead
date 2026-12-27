import { useTranslation } from 'react-i18next'
import ExternalLink from './ExternalLink'
import { XIcon } from './Icons'

export const HOMEBREW_7_POST = 'https://brew.sh/2026/09/13/homebrew-7.0.0/'

interface Props {
  exporting?: boolean
  onExport: () => void
  onDismiss: () => void
}

/**
 * One-time notice for Intel Mac users: Homebrew 7 moved Intel to Tier 3 and
 * stops running on it after 1 September 2027. Links the announcement and
 * offers a Brewfile export for the next Mac. Stays until dismissed, and the
 * dismissal is saved (see IntelNoticeSignal.ts).
 */
export default function IntelNotice({ exporting = false, onExport, onDismiss }: Props) {
  const { t } = useTranslation()
  return (
    <div
      role="region"
      aria-label={t('app.intelNotice.message')}
      className="alert alert-soft alert-warning drag-region rounded-none border-0 border-b border-base-300 gap-3 py-2 shrink-0"
    >
      <span className="text-sm flex-1 min-w-0 wrap-anywhere">
        {t('app.intelNotice.message')}{' '}
        <ExternalLink href={HOMEBREW_7_POST} className="link font-medium no-drag">
          {t('app.intelNotice.learnMore')}
        </ExternalLink>
      </span>
      <button
        type="button"
        className="btn btn-sm no-drag shrink-0 whitespace-nowrap"
        onClick={onExport}
        disabled={exporting}
      >
        {exporting ? t('app.intelNotice.exporting') : t('app.intelNotice.exportButton')}
      </button>
      <button
        type="button"
        className="btn btn-ghost btn-sm btn-circle no-drag shrink-0"
        aria-label={t('app.intelNotice.dismiss')}
        title={t('app.intelNotice.dismiss')}
        onClick={onDismiss}
      >
        <XIcon className="size-4" />
      </button>
    </div>
  )
}
