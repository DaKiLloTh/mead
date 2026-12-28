import { useSignal } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { useTapTrust } from '../lib/tapTrust'
import { useTrust, type Refusal } from '../lib/trust'
import { AlertIcon } from './Icons'

interface Props {
  /** Names of the untrusted taps to offer. */
  taps: string[]
  /** The one formula, cask or command Homebrew refused to load. Offers to trust just that, as well as its tap. */
  refusal?: Refusal | null
  onTrusted?: () => void
}

/**
 * Says why packages are missing or a job stopped, with a button to trust each tap that's hiding them. When
 * Homebrew named the one item it refused, it also offers to trust only that, which lets less in than its tap.
 */
export default function UntrustedTapNotice({ taps, refusal, onTrusted }: Props) {
  const { t } = useTranslation()
  const tapTrust = useTapTrust()
  const trust = useTrust()
  const busy = useSignal(false)

  async function run(action: () => Promise<boolean>) {
    busy.value = true
    const trusted = await action()
    busy.value = false
    if (trusted) onTrusted?.()
  }

  return (
    <div role="status" className="alert alert-warning alert-soft text-xs py-2">
      <AlertIcon className="size-4" />
      <span>
        {refusal
          ? t('security.trust.refused', {
              kind: t(`security.trust.kindName.${refusal.kind}`),
              name: refusal.name,
              tap: refusal.tap,
            })
          : t('taps.untrustedNotice')}
      </span>
      <div className="flex flex-wrap gap-1">
        {refusal && (
          <button
            type="button"
            className="btn btn-xs"
            disabled={busy.value}
            onClick={() => void run(() => trust.trust(refusal.kind, refusal.name, refusal.tap))}
          >
            {t('security.trust.trustNamed', { name: refusal.name })}
          </button>
        )}
        {taps.map((name) => (
          <button
            type="button"
            key={name}
            className="btn btn-xs"
            disabled={busy.value}
            onClick={() => void run(() => tapTrust.trust(name))}
          >
            {refusal ? t('security.trust.trustWholeTap', { name }) : t('taps.trustNamed', { name })}
          </button>
        ))}
      </div>
    </div>
  )
}
