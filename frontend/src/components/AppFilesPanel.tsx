import { useSignal } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { useConfirm } from '../context/ConfirmContext'
import { useJobs } from '../context/JobsContext'
import { api, type AppFile } from '../lib/api'
import { formatBytes } from '../lib/format'
import ErrorAlert from './ErrorAlert'
import { TrashIcon } from './Icons'

/** A path in the home folder, written from ~ the way people know it. */
export const shortPath = (path: string) => path.replace(/^\/Users\/[^/]+\//, '~/')

/** The settings, caches and support files a cask's app keeps around the Mac. */
export default function AppFilesPanel({ cask }: { cask: string }) {
  const { t } = useTranslation()
  const { notify } = useJobs()
  const confirm = useConfirm()
  const files = useSignal<AppFile[] | null>(null)
  const chosen = useSignal<Set<string>>(new Set())
  const busy = useSignal(false)
  const error = useSignal<string | null>(null)

  async function find() {
    busy.value = true
    error.value = null
    try {
      const found = await api.findAppFiles(cask)
      files.value = found
      chosen.value = new Set(found.filter((f) => !f.needsAdmin).map((f) => f.path))
    } catch (e) {
      error.value = String(e)
    } finally {
      busy.value = false
    }
  }

  function toggle(path: string) {
    const next = new Set(chosen.value)
    if (!next.delete(path)) next.add(path)
    chosen.value = next
  }

  async function trash() {
    const paths = [...chosen.value]
    const { ok } = await confirm({
      title: t('packageDetail.appFilesConfirmTitle', { count: paths.length }),
      body: paths.join('\n'),
      confirmLabel: t('packageDetail.appFilesTrash'),
    })
    if (!ok) return
    busy.value = true
    try {
      await api.trashAppFiles(cask, paths)
      notify('success', t('packageDetail.appFilesTrashed'))
    } catch (e) {
      notify('error', String(e))
    } finally {
      busy.value = false
    }
    await find()
  }

  const list = files.value ?? []
  const size = list.filter((f) => chosen.value.has(f.path)).reduce((sum, f) => sum + f.sizeBytes, 0)
  return (
    <div className="space-y-2">
      <div className="font-medium text-xs uppercase text-base-content/50">{t('packageDetail.appFilesTitle')}</div>
      <p className="text-xs text-base-content/60">{t('packageDetail.appFilesBody')}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-xs" disabled={busy.value} onClick={() => void find()}>
          {busy.value && <span className="loading loading-spinner loading-xs" />} {t('packageDetail.appFilesFind')}
        </button>
        {chosen.value.size > 0 && (
          <button
            type="button"
            className="btn btn-xs btn-error btn-outline"
            disabled={busy.value}
            onClick={() => void trash()}
          >
            <TrashIcon className="size-3.5" /> {t('packageDetail.appFilesTrashSize', { size: formatBytes(size) })}
          </button>
        )}
      </div>
      {error.value && <ErrorAlert title={t('packageDetail.appFilesError')} message={error.value} className="text-xs" />}
      {files.value && list.length === 0 && (
        <p className="text-xs text-base-content/60">{t('packageDetail.appFilesNone')}</p>
      )}
      {list.length > 0 && (
        <ul className="rounded-box border border-base-300 divide-y divide-base-300 max-h-60 overflow-y-auto">
          {list.map((f) => (
            <li key={f.path} className="flex items-center gap-2 px-2 py-1.5 text-xs">
              <input
                type="checkbox"
                className="checkbox checkbox-xs"
                aria-label={f.path}
                checked={chosen.value.has(f.path)}
                disabled={f.needsAdmin || busy.value}
                onChange={() => toggle(f.path)}
              />
              <span className="font-mono truncate flex-1" title={f.path}>
                {shortPath(f.path)}
              </span>
              {f.needsAdmin && (
                <span className="badge badge-xs badge-outline shrink-0" title={t('packageDetail.appFilesAdminHint')}>
                  {t('packageDetail.appFilesAdmin')}
                </span>
              )}
              <span className="text-base-content/60 shrink-0 tabular-nums">{formatBytes(f.sizeBytes)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
