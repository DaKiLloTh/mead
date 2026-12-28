import { useTranslation } from 'react-i18next'
import { api } from './api'
import { useConfirm } from '../context/ConfirmContext'
import { useJobs } from '../context/JobsContext'
import { bump } from '../context/RefreshSignal'
import { loadTaps, tapsSignal } from '../context/TapsSignal'
import { loadTrust } from '../context/TrustSignal'

const untrustedTapRe = /from untrusted tap ([\w.-]+\/[\w-]+(?:\.[\w-]+)*)/

/** The tap named in Homebrew's "Refusing to load ... from untrusted tap a/b." error, or null. */
export function untrustedTapIn(output: string | undefined): string | null {
  return untrustedTapRe.exec(output ?? '')?.[1] ?? null
}

/**
 * Trusts or untrusts a tap. Both ask first, and resolve to whether the tap's
 * trust changed.
 */
export function useTapTrust() {
  const { t } = useTranslation()
  const { runAction } = useJobs()
  const confirm = useConfirm()

  async function change(action: () => Promise<string>): Promise<boolean> {
    const job = await runAction(action)
    await Promise.all([loadTaps(), loadTrust()])
    if (job.status !== 'success') return false
    bump()
    return true
  }

  async function trust(name: string): Promise<boolean> {
    const remote = tapsSignal.peek().taps.find((tap) => tap.name === name)?.remote
    const { ok } = await confirm({
      title: t('taps.confirmTrustTitle', { name }),
      body: [remote, t('taps.confirmTrustBody')].filter(Boolean).join('\n\n'),
      confirmLabel: t('taps.trustButton'),
      cancelLabel: t('taps.notNow'),
    })
    return ok && change(() => api.tapTrust(name))
  }

  async function untrust(name: string): Promise<boolean> {
    const { ok } = await confirm({
      title: t('taps.confirmUntrustTitle', { name }),
      body: t('taps.confirmUntrustBody'),
      confirmLabel: t('taps.untrustButton'),
      danger: true,
    })
    return ok && change(() => api.tapUntrust(name))
  }

  return { trust, untrust }
}
