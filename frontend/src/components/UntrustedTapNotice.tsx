import { useSignal } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { useTapTrust } from '../lib/tapTrust'
import { AlertIcon } from './Icons'

interface Props {
  /** Names of the untrusted taps to offer. */
  taps: string[]
  onTrusted?: () => void
}

/** Says why packages are missing, with a button to trust each tap that's hiding them. */
export default function UntrustedTapNotice({ taps, onTrusted }: Props) {
  const { t } = useTranslation()
  const { trust } = useTapTrust()
  const busy = useSignal(false)

  async function onTrust(name: string) {
    busy.value = true
    const trusted = await trust(name)
    busy.value = false
    if (trusted) onTrusted?.()
  }

  return (
    <div role="status" className="alert alert-warning alert-soft text-xs py-2">
      <AlertIcon className="size-4" />
      <span>{t('taps.untrustedNotice')}</span>
      <div className="flex flex-wrap gap-1">
        {taps.map((name) => (
          <button
            type="button"
            key={name}
            className="btn btn-xs"
            disabled={busy.value}
            onClick={() => void onTrust(name)}
          >
            {t('taps.trustNamed', { name })}
          </button>
        ))}
      </div>
    </div>
  )
}
