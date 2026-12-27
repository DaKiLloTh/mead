import { useSignal, useSignalEffect } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { useConfirm } from '../context/ConfirmContext'
import { useJobs } from '../context/JobsContext'
import { bump } from '../context/RefreshSignal'
import { api, HistoryEntry } from '../lib/api'
import { installOlderVersion } from '../lib/installOlder'
import { lastUpgrade } from '../lib/previousVersion'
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
  const history = useSignal<HistoryEntry[]>([])

  useSignalEffect(() => {
    void api.getUserData().then((d) => (history.value = d.history ?? []))
  })

  async function install() {
    const v = version.value.trim()
    busy.value = true
    try {
      if (await installOlderVersion({ confirm, runAction, notify, t }, name, v)) version.value = ''
    } finally {
      bump()
      busy.value = false
    }
  }

  const previous = lastUpgrade(history.value, name)
  async function installPrevious() {
    if (!previous) return
    busy.value = true
    try {
      await installOlderVersion({ confirm, runAction, notify, t }, name, previous.from, true)
    } finally {
      bump()
      busy.value = false
    }
  }

  const valid = looksLikeVersion(version.value.trim())
  return (
    <div>
      <div className="font-medium text-xs uppercase text-base-content/50 mb-1">{t('packageDetail.olderTitle')}</div>
      {previous && (
        <div className="mb-2">
          <button type="button" className="btn btn-xs btn-outline" disabled={busy.value} onClick={installPrevious}>
            <DownloadIcon className="size-3.5" />
            {t('history.previousButton', { version: previous.from })}
          </button>
          <p className="text-base-content/50 text-xs mt-1">
            {t('history.previousHint', { from: previous.from, to: previous.to })}
          </p>
        </div>
      )}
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
