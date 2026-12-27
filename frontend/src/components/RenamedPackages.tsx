import { useComputed, useSignal } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { api, type BrewPackage } from '../lib/api'
import { useConfirm } from '../context/ConfirmContext'
import { installedPackagesSignal } from '../context/InstalledPackagesSignal'
import { useJobs } from '../context/JobsContext'
import { bump } from '../context/RefreshSignal'
import PackageIcon from './PackageIcon'

/** Installed packages that Homebrew has renamed but not yet moved to the new name. */
export function renamedPackages(packages: BrewPackage[] | null): BrewPackage[] {
  return (packages ?? []).filter((p) => p.installed && p.renamedFrom)
}

/** Offers `brew migrate` for packages still installed under an old name. Shows nothing when there are none. */
export default function RenamedPackages() {
  const { t } = useTranslation()
  const { runAction } = useJobs()
  const confirm = useConfirm()
  const busy = useSignal<string | null>(null)
  const renamed = useComputed(() => renamedPackages(installedPackagesSignal.value.packages))

  async function move(p: BrewPackage) {
    const { ok } = await confirm({
      title: t('renamed.confirmTitle', { old: p.renamedFrom, name: p.name }),
      body: t('renamed.confirmBody'),
      confirmLabel: t('renamed.confirmLabel'),
    })
    if (!ok) return
    busy.value = p.name
    try {
      await runAction(() => api.migrateRenamed(p.renamedFrom, p.isCask))
    } finally {
      busy.value = null
      bump()
    }
  }

  if (renamed.value.length === 0) return null
  return (
    <section
      className="rounded-box border border-base-300/60 bg-base-200 p-4 min-w-0"
      aria-labelledby="renamed-packages-title"
    >
      <h2 id="renamed-packages-title" className="font-semibold">
        {t('renamed.title')}
      </h2>
      <p className="text-sm text-base-content/70 mb-2">{t('renamed.body')}</p>
      <ul className="divide-y divide-base-300/60">
        {renamed.value.map((p) => (
          <li key={`${p.isCask ? 'c' : 'f'}:${p.name}`} className="flex items-center gap-3 py-2">
            <PackageIcon name={p.name} isCask={p.isCask} className="size-8" />
            <span className="min-w-0 flex-1">
              <span className="block font-medium truncate" title={p.name}>
                {p.name}
              </span>
              <span className="block font-mono text-xs text-base-content/60 truncate" title={p.renamedFrom}>
                {t('renamed.installedAs', { old: p.renamedFrom })}
              </span>
            </span>
            <button
              type="button"
              className="btn btn-sm"
              aria-label={t('renamed.moveAria', { old: p.renamedFrom, name: p.name })}
              disabled={busy.value !== null}
              onClick={() => void move(p)}
            >
              {busy.value === p.name && <span className="loading loading-spinner loading-xs" />}
              {t('renamed.move')}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
