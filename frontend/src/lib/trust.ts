import { useTranslation } from 'react-i18next'
import { api, type TrustKind } from './api'
import { useTapTrust } from './tapTrust'
import { useConfirm } from '../context/ConfirmContext'
import { useJobs } from '../context/JobsContext'
import { bump } from '../context/RefreshSignal'
import { loadTaps, tapsSignal } from '../context/TapsSignal'
import { loadTrust } from '../context/TrustSignal'

/** What Homebrew refused to load, from its "Refusing to load" error. */
export interface Refusal {
  kind: Exclude<TrustKind, 'tap'>
  /** The tap-qualified name, such as hashicorp/tap/terraform. */
  name: string
  tap: string
}

const refusalRe = /Refusing to load (formula|cask|command) (\S+) from untrusted tap ([\w.-]+\/[\w-]+(?:\.[\w-]+)*)/

/** The formula, cask or command Homebrew refused to load because its tap isn't trusted, or null. */
export function untrustedRefusal(output: string | undefined): Refusal | null {
  const m = refusalRe.exec(output ?? '')
  return m ? { kind: m[1] as Refusal['kind'], name: m[2], tap: m[3] } : null
}

/** The label for a kind, in the order the Trust tab sorts them. */
export const trustKinds: TrustKind[] = ['tap', 'formula', 'cask', 'command']

/**
 * Trusts or untrusts one tap, formula, cask or command. Both ask first, saying
 * what the change lets Homebrew do, and resolve to whether the trust changed.
 * A tap goes through the same confirm as on the Taps page.
 */
export function useTrust() {
  const { t } = useTranslation()
  const { runAction } = useJobs()
  const confirm = useConfirm()
  const tapTrust = useTapTrust()

  async function change(action: () => Promise<string>): Promise<boolean> {
    const job = await runAction(action)
    await Promise.all([loadTrust(), loadTaps()])
    if (job.status !== 'success') return false
    bump()
    return true
  }

  async function trust(kind: TrustKind, name: string, tap?: string): Promise<boolean> {
    if (kind === 'tap') return tapTrust.trust(name)
    const from = tap ?? name.slice(0, name.lastIndexOf('/'))
    const remote = tapsSignal.peek().taps.find((x) => x.name === from)?.remote
    const { ok } = await confirm({
      title: t('security.trust.confirmTrustTitle', { name }),
      body: [
        t(`security.trust.allows.${kind}`, { tap: from, item: name.slice(name.lastIndexOf('/') + 1) }),
        t('security.trust.confirmTrustRisk', { tap: from }) + (remote ? `\n${remote}` : ''),
      ].join('\n\n'),
      confirmLabel: t('security.trust.trustButton'),
      cancelLabel: t('taps.notNow'),
    })
    return ok && change(() => api.trustAdd(kind, name))
  }

  async function untrust(kind: TrustKind, name: string, tap?: string): Promise<boolean> {
    const { ok } = await confirm({
      title: t('security.trust.confirmUntrustTitle', { name }),
      body:
        kind === 'tap'
          ? t('security.trust.confirmUntrustTapBody')
          : t('security.trust.confirmUntrustBody', { tap: tap ?? name.slice(0, name.lastIndexOf('/')) }),
      confirmLabel: t('security.trust.revoke'),
      danger: true,
    })
    if (!ok) return false
    return change(() => (kind === 'tap' ? api.tapUntrust(name) : api.trustRemove(kind, name)))
  }

  return { trust, untrust }
}
