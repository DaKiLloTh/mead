import { useSignal } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { api } from '../lib/api'
import { CheckIcon, CopyIcon } from './Icons'

/**
 * Text to copy and run by hand, with a Copy button. mead never runs these
 * itself: they are for Terminal.
 */
export default function CopyCommand({ label, text }: { label: string; text: string }) {
  const { t } = useTranslation()
  const copied = useSignal(false)

  async function copy() {
    // The app copies natively; a browser (the server build) has its own clipboard.
    const ok =
      (await api.copyText(text).catch(() => false)) ||
      (await navigator.clipboard?.writeText(text).then(
        () => true,
        () => false
      ))
    if (ok) {
      copied.value = true
      setTimeout(() => (copied.value = false), 2000)
    }
  }

  return (
    <div className="space-y-1">
      <p className="text-xs text-base-content/70">{label}</p>
      <div className="flex items-start gap-2">
        <code className="flex-1 min-w-0 rounded-box bg-floor px-3 py-2 text-xs font-mono whitespace-pre-wrap break-all select-all">
          {text}
        </code>
        <button
          type="button"
          className="btn btn-sm shrink-0"
          aria-label={t('setup.copyLabel', { label })}
          onClick={() => void copy()}
        >
          {copied.value ? <CheckIcon className="size-4" /> : <CopyIcon className="size-4" />}
          <span aria-live="polite">{copied.value ? t('setup.copied') : t('setup.copy')}</span>
        </button>
      </div>
    </div>
  )
}
