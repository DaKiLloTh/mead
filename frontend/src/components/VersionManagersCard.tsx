import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { api, type VersionManager } from '../lib/api'
import { useJobs } from '../context/JobsContext'
import { useConfirm } from '../context/ConfirmContext'
import { bump } from '../context/RefreshSignal'
import { RefreshIcon } from './Icons'

const KEG_STATE_KEYS: Record<string, string> = {
  synced: 'versionSync.stateSynced',
  notSynced: 'versionSync.stateNotSynced',
  blocked: 'versionSync.stateBlocked',
}

/** One manager: its versions from Homebrew and whether each is linked. */
function ManagerRow({ m, busy, onSync }: { m: VersionManager; busy: boolean; onSync: (m: VersionManager) => void }) {
  const { t } = useTranslation()
  const name = m.id
  return (
    <li className="rounded-box border border-base-300 bg-floor p-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-medium">{t('versionSync.manager', { name, language: m.language })}</h3>
        <span className={`badge badge-sm ${m.needsSync ? 'badge-warning badge-soft' : 'badge-ghost'}`}>
          {t(m.needsSync ? 'versionSync.needsSync' : 'versionSync.upToDate')}
        </span>
        <span className="flex-1" />
        <button
          data-guide="maintenance-version-sync"
          type="button"
          className="btn btn-sm"
          disabled={busy || !m.available}
          onClick={() => onSync(m)}
        >
          {busy ? <span className="loading loading-spinner loading-xs" /> : <RefreshIcon className="size-4" />}
          {t('versionSync.sync', { name })}
        </button>
      </div>
      {!m.available && <p className="text-xs text-warning">{t('versionSync.noCommand', { command: m.command })}</p>}
      {m.kegs.length === 0 ? (
        <p className="text-xs text-base-content/70">{t('versionSync.noVersions', { language: m.language })}</p>
      ) : (
        <ul className="space-y-1" aria-label={t('versionSync.versionsLabel', { language: m.language })}>
          {m.kegs.map((k) => (
            <li key={`${k.formula}:${k.version}`} className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-mono">{k.formula}</span>
              <span className="text-base-content/60">{k.version}</span>
              <span className={k.state === 'synced' ? 'text-success' : 'text-warning'}>
                {t(KEG_STATE_KEYS[k.state] ?? 'versionSync.stateNotSynced', { link: k.link })}
              </span>
            </li>
          ))}
        </ul>
      )}
      {m.broken > 0 && <p className="text-xs text-warning">{t('versionSync.broken', { count: m.broken })}</p>}
      {m.links.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer">{t('versionSync.links', { count: m.links.length })}</summary>
          <p className="font-mono text-base-content/70 mt-1 break-all">{m.versions}</p>
          <ul className="mt-1 space-y-0.5 max-h-40 overflow-y-auto">
            {m.links.map((l) => (
              <li key={l.name} className="font-mono break-all">
                {l.name} {'->'} {l.target}
                {l.broken && <span className="text-warning"> ({t('versionSync.linkBroken')})</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  )
}

/**
 * Maintenance > Doctor: nodenv, pyenv and rbenv on this Mac, and whether
 * Homebrew's node, python and ruby versions are linked into them. The button
 * runs brew's own sync command as a job, after a confirm that says what it
 * links. It shows nothing when none of the three is installed.
 */
export default function VersionManagersCard() {
  const { t } = useTranslation()
  const { runAction, notify } = useJobs()
  const confirm = useConfirm()
  const managers = useSignal<VersionManager[]>([])
  const syncing = useSignal<string | null>(null)

  async function load() {
    try {
      managers.value = await api.versionManagers()
    } catch {
      managers.value = []
    }
  }
  useSignalEffect(() => untracked(() => void load()))

  const here = managers.value.filter((m) => m.installed)
  if (here.length === 0) return null

  async function sync(m: VersionManager) {
    const { ok } = await confirm({
      title: t('versionSync.confirmTitle', { name: m.id }),
      body:
        t('versionSync.confirmBody', { command: m.command, language: m.language, folder: m.versions }) +
        (m.id === 'pyenv' ? ' ' + t('versionSync.confirmPyenv') : ''),
      confirmLabel: t('versionSync.confirmLabel', { name: m.id }),
    })
    if (!ok) return
    syncing.value = m.id
    try {
      const job = await runAction(() => api.syncVersionManager(m.id))
      if (job.status === 'success') notify('success', t('versionSync.done', { name: m.id }))
      bump()
      await load()
    } finally {
      syncing.value = null
    }
  }

  return (
    <section
      aria-labelledby="version-sync-title"
      data-guide="maintenance-version-managers"
      className="rounded-box border border-base-300 bg-base-200 shadow-card p-4 space-y-3"
    >
      <div>
        <h2 id="version-sync-title" className="text-sm font-semibold">
          {t('versionSync.title')}
        </h2>
        <p className="text-xs text-base-content/70">{t('versionSync.intro')}</p>
      </div>
      <ul className="space-y-2">
        {here.map((m) => (
          <ManagerRow key={m.id} m={m} busy={syncing.value === m.id} onSync={(x) => void sync(x)} />
        ))}
      </ul>
    </section>
  )
}
