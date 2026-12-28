import { useComputed, useSignal } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import {
  api,
  type SnapshotDiff,
  type SnapshotInfo,
  type SnapshotItem,
  type SnapshotRestore,
  type SnapshotSettings,
} from '../lib/api'
import { useJobs } from '../context/JobsContext'
import { useConfirm } from '../context/ConfirmContext'
import { bump, useRefreshEffect } from '../context/RefreshSignal'
import { useUninstallMany } from '../lib/useUninstall'
import {
  changeParts,
  countParts,
  itemKey,
  keepChoices,
  kindKey,
  noChange,
  packagesOf,
  REASON_KEYS,
  shortName,
} from '../lib/snapshots'
import { formatBytes } from '../lib/format'
import { CheckIcon, DownloadIcon, RefreshIcon, TrashIcon } from './Icons'
import ErrorAlert from './ErrorAlert'
import PlanGroup from './PlanGroup'
import TableShell from './TableShell'
import LoadingRow from './LoadingRow'
import EmptyState from './EmptyState'
import { SKIP_KEYS } from './MoveToNewMac'

type Panel = { kind: 'diff' | 'restore'; id: string } | null

const when = (iso: string) => new Date(iso).toLocaleString()

function KindBadge({ kind }: { kind: string }) {
  const { t } = useTranslation()
  const key = kindKey(kind)
  return <span className="badge badge-sm badge-ghost whitespace-nowrap">{key ? t(key) : kind}</span>
}

function ItemList({ items, label }: { items: SnapshotItem[]; label: string }) {
  return (
    <ul className="space-y-1 max-h-56 overflow-y-auto pr-1" aria-label={label}>
      {items.map((i) => (
        <li key={itemKey(i)} className="flex items-center gap-2 text-xs">
          <KindBadge kind={i.kind} />
          <span className="font-mono break-all">{i.name}</span>
        </li>
      ))}
    </ul>
  )
}

/** What a snapshot differs by, as the short label in the list. */
function Changes({ change }: { change: SnapshotInfo['change'] }) {
  const { t } = useTranslation()
  if (change.first) return <span className="text-base-content/70">{t('snapshots.changeFirst')}</span>
  if (noChange(change)) return <span className="text-base-content/70">{t('snapshots.changeNone')}</span>
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-0.5">
      {changeParts(change).map((p) => (
        <span key={p.kind} className={p.kind === 'removed' ? 'text-warning' : p.kind === 'added' ? 'text-success' : ''}>
          {t(`snapshots.change_${p.kind}`, { count: p.count })}
        </span>
      ))}
    </span>
  )
}

/**
 * Dated snapshots of what is installed: save one, compare it with now, put it
 * back or export it as a Brewfile. They live in a folder on this Mac and go
 * nowhere else. Restoring only installs what is missing, as one job in the
 * queue after a preview and a confirm. Taking away what was added since is a
 * separate step the person chooses.
 */
export default function Snapshots() {
  const { t } = useTranslation()
  const { runAction, notify } = useJobs()
  const confirm = useConfirm()
  const uninstallMany = useUninstallMany()

  const settings = useSignal<SnapshotSettings | null>(null)
  const list = useSignal<SnapshotInfo[] | null>(null)
  const error = useSignal<string | null>(null)
  const saving = useSignal(false)
  const busy = useSignal<string | null>(null)

  const panel = useSignal<Panel>(null)
  const diff = useSignal<SnapshotDiff | null>(null)
  const restore = useSignal<SnapshotRestore | null>(null)
  const panelLoading = useSignal(false)
  const panelError = useSignal<string | null>(null)
  const extras = useSignal<Set<string>>(new Set())
  const working = useSignal(false)
  const done = useSignal<{ text: string; failed: boolean } | null>(null)

  async function load() {
    try {
      const [s, l] = await Promise.all([api.snapshotSettings(), api.snapshots()])
      settings.value = s
      list.value = l
      error.value = null
    } catch (e) {
      error.value = String(e)
    }
  }

  useRefreshEffect(() => void load())

  function closePanel() {
    panel.value = null
    diff.value = null
    restore.value = null
    panelError.value = null
    done.value = null
    extras.value = new Set()
  }

  async function take() {
    saving.value = true
    try {
      await api.saveSnapshot()
      notify('success', t('snapshots.savedToast'))
      await load()
    } catch (e) {
      notify('error', String(e))
    } finally {
      saving.value = false
    }
  }

  async function changeSettings(auto: boolean, keep: number) {
    try {
      await api.setSnapshotSettings(auto, keep)
    } catch (e) {
      notify('error', String(e))
    }
    await load()
  }

  async function compare(s: SnapshotInfo) {
    closePanel()
    panel.value = { kind: 'diff', id: s.id }
    panelLoading.value = true
    try {
      diff.value = await api.snapshotDiff(s.id)
    } catch (e) {
      panelError.value = String(e)
    } finally {
      panelLoading.value = false
    }
  }

  async function openRestore(s: SnapshotInfo) {
    closePanel()
    panel.value = { kind: 'restore', id: s.id }
    panelLoading.value = true
    try {
      restore.value = await api.previewSnapshotRestore(s.id)
    } catch (e) {
      panelError.value = String(e)
    } finally {
      panelLoading.value = false
    }
  }

  async function exportBrewfile(s: SnapshotInfo) {
    busy.value = s.id
    try {
      const path = await api.exportSnapshot(s.id)
      if (path) notify('success', t('snapshots.exportedToast', { path }))
    } catch (e) {
      notify('error', String(e))
    } finally {
      busy.value = null
    }
  }

  async function remove(s: SnapshotInfo) {
    const { ok } = await confirm({
      title: t('snapshots.confirmDeleteTitle'),
      body: t('snapshots.confirmDeleteBody', { when: when(s.taken) }),
      confirmLabel: t('snapshots.confirmDeleteLabel'),
      danger: true,
    })
    if (!ok) return
    busy.value = s.id
    try {
      await api.deleteSnapshot(s.id)
      if (panel.value?.id === s.id) closePanel()
      await load()
    } catch (e) {
      notify('error', String(e))
    } finally {
      busy.value = null
    }
  }

  const toInstall = useComputed(() => {
    const p = restore.value?.plan
    return p ? p.install.length + p.other.length + p.tapsToAdd.length : 0
  })
  const extraPackages = useComputed(() => packagesOf(restore.value?.extra ?? []))
  const chosenExtras = useComputed(() => extraPackages.value.filter((i) => extras.value.has(itemKey(i))))

  async function approveRestore() {
    const r = restore.value
    if (!r) return
    const names = [...r.plan.install.map((i) => i.name), ...r.plan.other, ...r.plan.tapsToAdd]
    const { ok } = await confirm({
      title: t('snapshots.confirmRestoreTitle', { count: toInstall.value }),
      body: t('snapshots.confirmRestoreBody', { when: when(r.info.taken), names: names.join(', ') }),
      confirmLabel: t('snapshots.confirmRestoreLabel'),
    })
    if (!ok) return
    working.value = true
    done.value = null
    try {
      const job = await runAction(() => api.restoreSnapshot(r.info.id))
      done.value =
        job.status === 'success'
          ? { text: t('snapshots.restoreDone'), failed: false }
          : { text: t('snapshots.restoreFailed'), failed: true }
      bump()
      restore.value = await api.previewSnapshotRestore(r.info.id)
    } catch (e) {
      panelError.value = String(e)
    } finally {
      working.value = false
    }
  }

  async function removeExtras() {
    const targets = chosenExtras.value
    if (targets.length === 0) return
    const { ok } = await confirm({
      title: t('snapshots.confirmRemoveTitle', { count: targets.length }),
      body: t('snapshots.confirmRemoveBody', { names: targets.map((i) => i.name).join(', ') }),
      confirmLabel: t('snapshots.confirmRemoveLabel'),
      danger: true,
    })
    if (!ok) return
    working.value = true
    try {
      await uninstallMany(
        targets.map((i) => ({ name: shortName(i.name), isCask: i.kind === 'cask', zap: false })),
        (names) => ({
          title: t('installed.elevateUninstallTitle'),
          body: t('installed.elevateBulkUninstallBody', { names: names.join(', ') }),
          confirmLabel: t('installed.elevateUninstallConfirmLabel'),
        })
      )
      extras.value = new Set()
      bump()
      if (restore.value) restore.value = await api.previewSnapshotRestore(restore.value.info.id)
    } catch (e) {
      panelError.value = String(e)
    } finally {
      working.value = false
    }
  }

  function toggleExtra(i: SnapshotItem, on: boolean) {
    const next = new Set(extras.value)
    if (on) next.add(itemKey(i))
    else next.delete(itemKey(i))
    extras.value = next
  }

  const s = settings.value
  const snaps = list.value
  const selected = snaps?.find((x) => x.id === panel.value?.id)

  return (
    <section className="space-y-4" aria-labelledby="snapshots-title">
      <div>
        <h2 id="snapshots-title" className="font-semibold">
          {t('snapshots.title')}
        </h2>
        <p className="text-sm text-base-content/70">{t('snapshots.intro')}</p>
        {s && (
          <p className="text-xs text-base-content/60 mt-1">
            {t('snapshots.privacy')} <span className="font-mono break-all">{s.dir}</span>
          </p>
        )}
      </div>

      {error.value && (
        <ErrorAlert title={t('snapshots.title')} message={error.value} onRetry={() => void load()} bee={false} />
      )}

      {s && (
        <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
          <label className="label cursor-pointer gap-2 text-sm whitespace-normal flex items-start max-w-md p-0">
            <input
              data-guide="snapshots-auto"
              type="checkbox"
              className="checkbox checkbox-sm mt-0.5"
              checked={s.auto}
              onChange={(e) => void changeSettings(e.currentTarget.checked, s.keep)}
            />
            <span>
              {t('snapshots.autoLabel')}
              <span className="block text-xs text-base-content/70">{t('snapshots.autoNote')}</span>
            </span>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <span>{t('snapshots.keepLabel')}</span>
            <select
              className="select select-sm w-fit"
              value={s.keep}
              onChange={(e) => void changeSettings(s.auto, Number(e.currentTarget.value))}
            >
              {keepChoices(s.keep).map((n) => (
                <option key={n} value={n} selected={n === s.keep}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <span className="text-xs text-base-content/60">
            {t('snapshots.usage', { count: s.count, size: formatBytes(s.bytes) })}
          </span>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          data-guide="snapshots-take"
          type="button"
          className="btn btn-sm btn-primary"
          disabled={saving.value}
          onClick={() => void take()}
        >
          {saving.value ? <span className="loading loading-spinner loading-xs" /> : <CheckIcon className="size-4" />}
          {t('snapshots.takeButton')}
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => void api.revealSnapshots().catch((e) => notify('error', String(e)))}
        >
          {t('snapshots.reveal')}
        </button>
      </div>

      {!snaps && !error.value && <LoadingRow bee={false}>{t('snapshots.loading')}</LoadingRow>}
      {snaps && snaps.length === 0 && (
        <EmptyState>
          <p className="font-medium">{t('snapshots.emptyTitle')}</p>
          <p className="text-sm">{t('snapshots.emptyBody')}</p>
        </EmptyState>
      )}

      {snaps && snaps.length > 0 && (
        <TableShell
          colgroup={[
            <col key="when" className="w-52" />,
            <col key="contents" className="hidden @xl:table-column" />,
            <col key="changes" className="w-44" />,
            <col key="actions" className="w-36 @3xl:w-[17.5rem]" />,
          ]}
        >
          <thead>
            <tr>
              <th scope="col">{t('snapshots.colWhen')}</th>
              <th scope="col" className="hidden @xl:table-cell">
                {t('snapshots.colContents')}
              </th>
              <th scope="col">{t('snapshots.colChanges')}</th>
              <th scope="col" className="text-right">
                <span className="sr-only">{t('snapshots.colActions')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {snaps.map((x) => (
              <tr key={x.id} className={panel.value?.id === x.id ? 'bg-surface-hi' : ''}>
                <th scope="row" className="font-normal align-top">
                  <div className="text-sm whitespace-nowrap">{when(x.taken)}</div>
                  <div className="text-xs text-base-content/60">
                    {t(REASON_KEYS[x.reason] ?? 'snapshots.reasonManual')}
                  </div>
                </th>
                <td className="hidden @xl:table-cell align-top text-xs">
                  <ul className="flex flex-wrap gap-x-3" aria-label={t('snapshots.colContents')}>
                    {countParts(x.counts).map(([key, n]) => (
                      <li key={key}>{t(key, { count: n })}</li>
                    ))}
                  </ul>
                </td>
                <td className="align-top text-xs">
                  <Changes change={x.change} />
                </td>
                <td className="align-top">
                  <div className="flex flex-wrap @3xl:flex-nowrap justify-end gap-1 whitespace-nowrap">
                    <button
                      data-guide="snapshots-row-compare"
                      type="button"
                      className="btn btn-xs"
                      aria-label={t('snapshots.compareAria', { when: when(x.taken) })}
                      onClick={() => void compare(x)}
                    >
                      <RefreshIcon className="size-3.5" /> {t('snapshots.compare')}
                    </button>
                    <button
                      data-guide="snapshots-row-restore"
                      type="button"
                      className="btn btn-xs"
                      aria-label={t('snapshots.restoreAria', { when: when(x.taken) })}
                      onClick={() => void openRestore(x)}
                    >
                      <DownloadIcon className="size-3.5" /> {t('snapshots.restore')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs btn-ghost"
                      aria-label={t('snapshots.exportAria', { when: when(x.taken) })}
                      disabled={busy.value === x.id}
                      onClick={() => void exportBrewfile(x)}
                    >
                      {t('snapshots.export')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs btn-ghost"
                      aria-label={t('snapshots.deleteAria', { when: when(x.taken) })}
                      title={t('snapshots.deleteAria', { when: when(x.taken) })}
                      disabled={busy.value === x.id}
                      onClick={() => void remove(x)}
                    >
                      <TrashIcon className="size-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}

      {panel.value && selected && (
        <div
          className="rounded-box border border-base-300 bg-base-200 shadow-card p-4 space-y-3"
          role="region"
          aria-label={t(panel.value.kind === 'diff' ? 'snapshots.diffLabel' : 'snapshots.restoreLabel', {
            when: when(selected.taken),
          })}
        >
          <div className="flex items-start justify-between gap-3">
            <h3 className="text-sm font-semibold">
              {t(panel.value.kind === 'diff' ? 'snapshots.diffHeading' : 'snapshots.restoreHeading', {
                when: when(selected.taken),
              })}
            </h3>
            <button type="button" className="btn btn-xs btn-ghost" onClick={closePanel}>
              {t('snapshots.close')}
            </button>
          </div>
          {panelLoading.value && <LoadingRow bee={false}>{t('snapshots.working')}</LoadingRow>}
          {panelError.value && <ErrorAlert title={t('snapshots.failedTitle')} message={panelError.value} bee={false} />}

          {panel.value.kind === 'diff' && diff.value && <DiffView diff={diff.value} />}

          {panel.value.kind === 'restore' && restore.value && (
            <div className="space-y-3">
              <p className="text-xs text-base-content/70">{t('snapshots.restoreNote')}</p>
              <div className="space-y-2">
                <PlanGroup title={t('moveMac.sectionInstall', { count: restore.value.plan.install.length })}>
                  {restore.value.plan.install.map((i) => (
                    <li key={`${i.cask}:${i.name}`} className="flex items-center gap-2 text-xs">
                      <span className="badge badge-sm badge-ghost">{i.cask ? 'cask' : 'brew'}</span>
                      <span className="font-mono break-all">{i.name}</span>
                    </li>
                  ))}
                </PlanGroup>
                <PlanGroup title={t('moveMac.sectionPresent', { count: restore.value.plan.present.length })}>
                  {restore.value.plan.present.map((i) => (
                    <li key={`${i.cask}:${i.name}`} className="flex items-center gap-2 text-xs">
                      <span className="badge badge-sm badge-ghost">{i.cask ? 'cask' : 'brew'}</span>
                      <span className="font-mono break-all">{i.name}</span>
                    </li>
                  ))}
                </PlanGroup>
                {restore.value.plan.skipped.length > 0 && (
                  <PlanGroup title={t('moveMac.sectionSkipped', { count: restore.value.plan.skipped.length })}>
                    {restore.value.plan.skipped.map((i) => (
                      <li key={`${i.cask}:${i.name}`} className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="badge badge-sm badge-ghost">{i.cask ? 'cask' : 'brew'}</span>
                        <span className="font-mono break-all">{i.name}</span>
                        <span className="text-base-content/70">
                          {t(SKIP_KEYS[i.reason] ?? 'moveMac.skipUnavailable')}
                        </span>
                      </li>
                    ))}
                  </PlanGroup>
                )}
                {restore.value.plan.tapsToAdd.length > 0 && (
                  <PlanGroup
                    title={t('moveMac.sectionTaps', { count: restore.value.plan.tapsToAdd.length })}
                    note={t('moveMac.tapNote')}
                  >
                    {restore.value.plan.tapsToAdd.map((tap) => (
                      <li key={tap} className="font-mono text-xs break-all">
                        {tap}
                      </li>
                    ))}
                  </PlanGroup>
                )}
                {restore.value.plan.other.length > 0 && (
                  <PlanGroup
                    title={t('moveMac.sectionOther', { count: restore.value.plan.other.length })}
                    note={t('moveMac.otherNote')}
                  >
                    {restore.value.plan.other.map((line) => (
                      <li key={line} className="font-mono text-xs break-all">
                        {line}
                      </li>
                    ))}
                  </PlanGroup>
                )}
              </div>

              {toInstall.value === 0 ? (
                <p role="status" className="text-sm text-success">
                  {t('snapshots.nothingToInstall')}
                </p>
              ) : (
                <div className="space-y-1">
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={working.value}
                    onClick={() => void approveRestore()}
                  >
                    {working.value ? (
                      <span className="loading loading-spinner loading-xs" />
                    ) : (
                      <DownloadIcon className="size-4" />
                    )}
                    {t('snapshots.installMissing', { count: toInstall.value })}
                  </button>
                  <p className="text-xs text-base-content/60">{t('snapshots.approveNote')}</p>
                </div>
              )}
              {done.value && (
                <p
                  role={done.value.failed ? 'alert' : 'status'}
                  className={`text-sm ${done.value.failed ? 'text-error' : 'text-success'}`}
                >
                  {done.value.text}
                </p>
              )}

              {extraPackages.value.length > 0 && (
                <fieldset className="space-y-2 border-t border-base-300 pt-3">
                  <legend className="text-sm font-semibold">
                    {t('snapshots.extraHeading', { count: extraPackages.value.length })}
                  </legend>
                  <p className="text-xs text-base-content/70">{t('snapshots.extraNote')}</p>
                  <ul className="space-y-1 max-h-56 overflow-y-auto pr-1">
                    {extraPackages.value.map((i) => (
                      <li key={itemKey(i)}>
                        <label className="flex items-center gap-2 text-xs cursor-pointer">
                          <input
                            type="checkbox"
                            className="checkbox checkbox-xs"
                            checked={extras.value.has(itemKey(i))}
                            disabled={working.value}
                            onChange={(e) => toggleExtra(i, e.currentTarget.checked)}
                          />
                          <KindBadge kind={i.kind} />
                          <span className="font-mono break-all">{i.name}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    className="btn btn-xs btn-error btn-outline"
                    disabled={working.value || chosenExtras.value.length === 0}
                    onClick={() => void removeExtras()}
                  >
                    <TrashIcon className="size-3.5" />{' '}
                    {t('snapshots.removeSelected', { count: chosenExtras.value.length })}
                  </button>
                </fieldset>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  )
}

/** How this Mac differs from a snapshot, in three lists. */
function DiffView({ diff }: { diff: SnapshotDiff }) {
  const { t } = useTranslation()
  const nothing = diff.added.length + diff.removed.length + diff.updated.length === 0
  return (
    <div className="space-y-3">
      <p className="text-sm" role="status">
        {nothing
          ? t('snapshots.diffNothing', { same: diff.same })
          : t('snapshots.diffSummary', {
              added: diff.added.length,
              removed: diff.removed.length,
              updated: diff.updated.length,
              same: diff.same,
            })}
      </p>
      {diff.added.length > 0 && (
        <div className="space-y-1">
          <h4 className="text-xs font-semibold text-success">
            {t('snapshots.addedHeading', { count: diff.added.length })}
          </h4>
          <p className="text-xs text-base-content/60">{t('snapshots.addedNote')}</p>
          <ItemList items={diff.added} label={t('snapshots.addedHeading', { count: diff.added.length })} />
        </div>
      )}
      {diff.removed.length > 0 && (
        <div className="space-y-1">
          <h4 className="text-xs font-semibold text-warning">
            {t('snapshots.removedHeading', { count: diff.removed.length })}
          </h4>
          <p className="text-xs text-base-content/60">{t('snapshots.removedNote')}</p>
          <ItemList items={diff.removed} label={t('snapshots.removedHeading', { count: diff.removed.length })} />
        </div>
      )}
      {diff.updated.length > 0 && (
        <div className="space-y-1">
          <h4 className="text-xs font-semibold">{t('snapshots.updatedHeading', { count: diff.updated.length })}</h4>
          <p className="text-xs text-base-content/60">{t('snapshots.updatedNote')}</p>
          <ul
            className="space-y-1 max-h-56 overflow-y-auto pr-1"
            aria-label={t('snapshots.updatedHeading', { count: diff.updated.length })}
          >
            {diff.updated.map((u) => (
              <li key={`${u.cask}:${u.name}`} className="flex flex-wrap items-center gap-2 text-xs">
                <span className="badge badge-sm badge-ghost">
                  {u.cask ? t('snapshots.kindCask') : t('snapshots.kindFormula')}
                </span>
                <span className="font-mono break-all">{u.name}</span>
                <span className="text-base-content/70">{t('snapshots.versionChange', { from: u.from, to: u.to })}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
