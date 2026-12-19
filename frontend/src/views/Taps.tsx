import { useSignal } from '@preact/signals'
import type { TargetedSubmitEvent } from 'preact'
import { useTranslation } from 'react-i18next'
import { api, Tap } from '../lib/api'
import { useTapTrust } from '../lib/tapTrust'
import { useJobs } from '../context/JobsContext'
import { useConfirm } from '../context/ConfirmContext'
import { bump, useRefreshEffect } from '../context/RefreshSignal'
import { loadTaps, tapsSignal, untrustedTaps } from '../context/TapsSignal'
import { ChevronDownIcon, ExternalLinkIcon, TapIcon, TrashIcon } from '../components/Icons'
import ExternalLink from '../components/ExternalLink'
import LoadingRow from '../components/LoadingRow'
import ErrorAlert from '../components/ErrorAlert'

function TrustBadge({ trust }: { trust: string }) {
  const { t } = useTranslation()
  if (trust === 'official') return <span className="badge badge-sm badge-ghost">{t('taps.badgeOfficial')}</span>
  if (trust === 'trusted') {
    return <span className="badge badge-sm badge-success badge-outline">{t('taps.badgeTrusted')}</span>
  }
  if (trust === 'untrusted') {
    return <span className="badge badge-sm badge-warning badge-outline">{t('taps.badgeUntrusted')}</span>
  }
  return null
}

export default function Taps() {
  const { t } = useTranslation()
  const { runAction } = useJobs()
  const confirm = useConfirm()
  const { trust, untrust } = useTapTrust()
  const { taps, loading, error } = tapsSignal.value
  const newTap = useSignal('')
  const adding = useSignal(false)
  const rowBusy = useSignal<string | null>(null)
  const expanded = useSignal<string | null>(null)
  const removeError = useSignal<Record<string, string>>({})

  useRefreshEffect(() => void loadTaps())

  async function addTap(e: TargetedSubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    const name = newTap.value.trim()
    if (!name) return
    const before = new Set(tapsSignal.peek().taps.map((tap) => tap.name))
    adding.value = true
    const job = await runAction(() => api.tapAdd(name))
    await loadTaps()
    adding.value = false
    if (job.status !== 'success') return
    newTap.value = ''
    bump()
    // Found by comparing lists, since Homebrew tidies the name that was typed
    // ("HashiCorp/homebrew-tap" becomes "hashicorp/tap").
    const added = untrustedTaps.peek().find((n) => !before.has(n))
    if (added) await trust(added)
  }

  async function changeTrust(tap: Tap) {
    rowBusy.value = tap.name
    await (tap.trust === 'untrusted' ? trust(tap.name) : untrust(tap.name))
    rowBusy.value = null
  }

  async function removeTap(name: string) {
    const { ok } = await confirm({
      title: t('taps.confirmRemoveTitle', { name }),
      danger: true,
      confirmLabel: t('taps.confirmRemoveLabel'),
    })
    if (!ok) return
    rowBusy.value = name
    removeError.value = { ...removeError.value, [name]: '' }
    const job = await runAction(() => api.tapRemove(name))
    rowBusy.value = null
    if (job.status === 'error') {
      removeError.value = { ...removeError.value, [name]: job.error || t('taps.removeFailedFallback') }
      return
    }
    bump()
  }

  async function forceRemoveTap(name: string) {
    const { ok } = await confirm({
      title: t('taps.confirmForceRemoveTitle', { name }),
      body: t('taps.confirmForceRemoveBody'),
      danger: true,
      confirmLabel: t('taps.confirmForceRemoveLabel'),
    })
    if (!ok) return
    rowBusy.value = name
    await runAction(() => api.tapRemoveForce(name))
    rowBusy.value = null
    removeError.value = { ...removeError.value, [name]: '' }
    bump()
  }

  return (
    <div className="p-6 max-w-2xl">
      <h1 className="text-2xl font-bold mb-1">{t('taps.title')}</h1>
      <p className="text-base-content/60 text-sm mb-4">{t('taps.subtitle')}</p>

      <form onSubmit={addTap} className="flex gap-2 mb-6">
        <label className="input input-sm flex-1">
          <TapIcon className="size-4 opacity-50" />
          <input
            type="text"
            placeholder={t('taps.addPlaceholder')}
            value={newTap.value}
            onChange={(e) => (newTap.value = e.currentTarget.value)}
          />
        </label>
        <button className="btn btn-sm btn-primary" type="submit" disabled={adding.value || !newTap.value.trim()}>
          {adding.value ? <span className="loading loading-spinner loading-xs" /> : t('taps.addButton')}
        </button>
      </form>

      {loading && taps.length === 0 ? (
        <LoadingRow>{t('common.loading')}</LoadingRow>
      ) : error ? (
        <ErrorAlert title={t('taps.errorTitle')} message={error} onRetry={() => void loadTaps()} />
      ) : (
        <ul className="menu bg-base-200 rounded-box w-full">
          {taps.map((tap) => (
            <li key={tap.name}>
              <div className="flex flex-col items-stretch p-0!">
                <div className="flex items-center gap-2 px-3 py-2">
                  <button
                    className="flex items-center gap-1.5 font-mono text-sm min-w-0"
                    aria-expanded={expanded.value === tap.name}
                    onClick={() => (expanded.value = expanded.value === tap.name ? null : tap.name)}
                  >
                    <ChevronDownIcon
                      className={`size-3.5 shrink-0 transition-transform ${expanded.value === tap.name ? '' : '-rotate-90'}`}
                    />
                    <span className="truncate">{tap.name}</span>
                  </button>
                  <TrustBadge trust={tap.trust} />
                  <span className="flex-1" />
                  {(tap.trust === 'trusted' || tap.trust === 'untrusted') && (
                    <button
                      className={`btn btn-xs ${tap.trust === 'untrusted' ? 'btn-primary' : 'btn-ghost'}`}
                      disabled={rowBusy.value === tap.name}
                      onClick={() => void changeTrust(tap)}
                    >
                      {tap.trust === 'untrusted' ? t('taps.trustButton') : t('taps.untrustButton')}
                    </button>
                  )}
                  <button
                    className="btn btn-xs btn-ghost text-error"
                    disabled={rowBusy.value === tap.name}
                    onClick={() => void removeTap(tap.name)}
                    title={t('taps.untapTooltip')}
                  >
                    <TrashIcon className="size-4" />
                  </button>
                </div>
                {expanded.value === tap.name && (
                  <div className="px-3 pb-3 text-xs text-base-content/60 space-y-0.5">
                    {tap.remote && (
                      <ExternalLink className="link inline-flex items-center gap-1" href={tap.remote}>
                        {tap.remote} <ExternalLinkIcon className="size-3" />
                      </ExternalLink>
                    )}
                    <div>
                      {t('taps.formulaCaskCounts', { formulaCount: tap.formulaCount, caskCount: tap.caskCount })}
                    </div>
                    {tap.lastCommit && <div>{t('taps.lastCommit', { commit: tap.lastCommit })}</div>}
                  </div>
                )}
                {removeError.value[tap.name] && (
                  <div className="px-3 pb-3">
                    <div className="alert alert-warning alert-soft text-xs flex items-center justify-between gap-2">
                      <span>{removeError.value[tap.name]}</span>
                      <button className="btn btn-xs" onClick={() => void forceRemoveTap(tap.name)}>
                        {t('taps.forceUntap')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </li>
          ))}
          {taps.length === 0 && <li className="text-base-content/50 text-sm px-3 py-2">{t('taps.noTaps')}</li>}
        </ul>
      )}
    </div>
  )
}
