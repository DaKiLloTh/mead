import { useSignal } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { useConfirm } from '../context/ConfirmContext'
import { useJobs } from '../context/JobsContext'
import { bump } from '../context/RefreshSignal'
import { api } from '../lib/api'
import { DownloadIcon } from './Icons'

/** Same rule as the Go side, so the button only lights up for something that could work. */
export const looksLikeVersion = (v: string) => /^[0-9A-Za-z][0-9A-Za-z._-]*$/.test(v) && !v.includes('..')

/** Installs an older version of a formula, as name@version, with `brew version-install`. */
export default function OlderVersionPanel({ name, current }: { name: string; current: string }) {
  const { t } = useTranslation()
  const { runAction, notify } = useJobs()
  const confirm = useConfirm()
  const version = useSignal('')
  const busy = useSignal(false)

  async function install() {
    const v = version.value.trim()
    busy.value = true
    try {
      const tapped = await api.coreTapped()
      const { ok } = await confirm({
        title: t('packageDetail.olderConfirmTitle', { name, version: v }),
        body: [t('packageDetail.olderConfirmBody'), !tapped && t('packageDetail.olderConfirmHistory')]
          .filter(Boolean)
          .join('\n\n'),
        confirmLabel: t('common.install'),
      })
      if (!ok) return
      if (!tapped && (await runAction(api.tapCore)).status !== 'success') return
      try {
        const job = await runAction(() => api.installVersion(name, v))
        if (job.status === 'success') {
          notify('success', t('packageDetail.olderInstalled', { name: `${name}@${v}` }))
          version.value = ''
        }
      } finally {
        if (!tapped) await runAction(api.untapCore)
        bump()
      }
    } catch (e) {
      notify('error', String(e))
    } finally {
      busy.value = false
    }
  }

  const valid = looksLikeVersion(version.value.trim())
  return (
    <div>
      <div className="font-medium text-xs uppercase text-base-content/50 mb-1">{t('packageDetail.olderTitle')}</div>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (valid) void install()
        }}
      >
        <input
          className="input input-xs w-32 font-mono"
          aria-label={t('packageDetail.olderVersionLabel')}
          placeholder={current}
          value={version.value}
          disabled={busy.value}
          onInput={(e) => (version.value = e.currentTarget.value)}
        />
        <button type="submit" className="btn btn-xs" disabled={busy.value || !valid}>
          {busy.value ? <span className="loading loading-spinner loading-xs" /> : <DownloadIcon className="size-3.5" />}
          {t('packageDetail.olderInstall')}
        </button>
      </form>
      <p className="text-base-content/50 text-xs mt-1">{t('packageDetail.olderHint')}</p>
    </div>
  )
}
