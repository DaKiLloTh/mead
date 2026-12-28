import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import type { DuplicateGroup, DuplicateItem } from '../lib/api'
import { api } from '../lib/api'
import { duplicatesSignal, scanDuplicates } from '../context/DuplicatesSignal'
import { useConfirm } from '../context/ConfirmContext'
import { useJobs } from '../context/JobsContext'
import { bump, refreshSignal } from '../context/RefreshSignal'
import { useUninstallMany } from '../lib/useUninstall'
import { useRunningApps } from '../lib/useRunningApps'
import { appsToTrash, canKeep, labelOf, packagesToUninstall, reasonOf, removedBy } from '../lib/duplicates'
import { formatBytes } from '../lib/format'
import { CheckIcon, RefreshIcon } from './Icons'
import EmptyState from './EmptyState'
import ErrorAlert from './ErrorAlert'
import LoadingRow from './LoadingRow'
import PackageIcon from './PackageIcon'
import TableShell from './TableShell'

function KindBadge({ item }: { item: DuplicateItem }) {
  const { t } = useTranslation()
  return <span className="badge badge-sm badge-ghost whitespace-nowrap">{t(`duplicates.kind_${item.kind}`)}</span>
}

/** Where a copy is from: its tap, or the folder an app copy sits in. */
function Where({ item }: { item: DuplicateItem }) {
  const { t } = useTranslation()
  if (item.kind === 'app') {
    return (
      <span className="font-mono text-xs break-all" title={item.path}>
        {item.path}
        {item.appStore && <span className="badge badge-sm badge-outline ml-2">{t('duplicates.appStore')}</span>}
      </span>
    )
  }
  return <span className="font-mono text-xs break-all">{item.tap}</span>
}

/**
 * What is installed twice: the same name from two taps, a formula and a cask that
 * are the same thing, an app next to the one a cask installed, and versioned
 * formulae that are both linked. The scan only reads. Keeping one copy removes
 * the others through the normal uninstall (the queue, History and the
 * administrator retry), and an app copy goes to the Trash.
 */
export default function DuplicatesTab() {
  const { t } = useTranslation()
  const confirm = useConfirm()
  const { notify } = useJobs()
  const uninstallMany = useUninstallMany()
  const running = useRunningApps()
  const working = useSignal<string | null>(null)
  const { groups, scanning, error } = duplicatesSignal.value

  // Looks when the tab opens, and again after anything changed.
  useSignalEffect(() => {
    void refreshSignal.value
    untracked(() => void scanDuplicates())
  })

  async function keep(group: DuplicateGroup, index: number) {
    const kept = group.items[index]
    const gone = removedBy(group, index)
    const apps = appsToTrash(gone)
    const caskNames = gone.filter((i) => i.kind === 'cask').map((i) => i.name)
    const open = await running.open(caskNames)
    const lines = gone.map((i) => `${labelOf(i)}  (${t(`duplicates.kind_${i.kind}`)}, ${formatBytes(i.sizeBytes)})`)
    const answer = await confirm({
      title: t('duplicates.confirmTitle', { name: labelOf(kept) }),
      body: [
        t('duplicates.confirmBody', { count: gone.length }),
        lines.join('\n'),
        apps.length > 0 ? t('duplicates.confirmTrash') : '',
        open.length > 0 ? running.note : '',
      ]
        .filter(Boolean)
        .join('\n\n'),
      confirmLabel: t('duplicates.confirmLabel'),
      danger: true,
      apps: open,
    })
    if (!(await running.settle(open, answer))) return
    working.value = group.id
    try {
      await uninstallMany(packagesToUninstall(gone), (names) => ({
        title: t('installed.elevateUninstallTitle'),
        body: t('installed.elevateBulkUninstallBody', { names: names.join(', ') }),
        confirmLabel: t('installed.elevateUninstallConfirmLabel'),
      }))
      for (const app of apps) {
        try {
          await api.trashDuplicateApp(app.path)
        } catch (e) {
          notify('error', String(e))
        }
      }
    } finally {
      working.value = null
      bump()
    }
  }

  return (
    <section className="space-y-4" aria-labelledby="duplicates-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="duplicates-title" className="font-semibold">
            {t('duplicates.title')}
          </h2>
          <p className="text-sm text-base-content/70 max-w-prose">{t('duplicates.intro')}</p>
        </div>
        <button
          data-guide="duplicates-scan"
          type="button"
          className="btn btn-sm"
          disabled={scanning}
          onClick={() => void scanDuplicates()}
        >
          {scanning ? <span className="loading loading-spinner loading-xs" /> : <RefreshIcon className="size-4" />}
          {t('duplicates.scan')}
        </button>
      </div>

      {error && (
        <ErrorAlert title={t('duplicates.title')} message={error} onRetry={() => void scanDuplicates()} bee={false} />
      )}

      {groups === null && !error && <LoadingRow>{t('duplicates.scanning')}</LoadingRow>}

      {groups && groups.length === 0 && (
        <EmptyState icon={CheckIcon} pose="smug">
          {t('duplicates.none')}
        </EmptyState>
      )}

      {groups && groups.length > 0 && (
        <p className="text-sm" role="status">
          {t('duplicates.found', { count: groups.length })}
        </p>
      )}

      {groups?.map((group) => {
        const reason = reasonOf(group)
        return (
          <section
            key={group.id}
            aria-labelledby={`dup-${group.id}`}
            className="rounded-box border border-base-300 bg-base-200 shadow-card p-4 space-y-3"
          >
            <div>
              <h3 id={`dup-${group.id}`} className="font-semibold wrap-anywhere">
                {group.name}
              </h3>
              <p className="text-sm text-base-content/70">{t(reason.key, reason.values)}</p>
            </div>
            <TableShell
              colgroup={[
                <col />,
                <col className="hidden @2xl:table-column w-24" />,
                <col className="hidden @xl:table-column w-24" />,
                <col className="w-24" />,
                <col className="w-36" />,
              ]}
            >
              <thead>
                <tr>
                  <th>{t('duplicates.colCopy')}</th>
                  <th className="hidden @2xl:table-cell">{t('duplicates.colType')}</th>
                  <th className="hidden @xl:table-cell">{t('duplicates.colVersion')}</th>
                  <th className="text-right">{t('duplicates.colSize')}</th>
                  <th className="text-right">{t('duplicates.colAction')}</th>
                </tr>
              </thead>
              <tbody>
                {group.items.map((item, index) => (
                  <tr key={`${item.kind}:${item.path || item.fullName}`}>
                    <td>
                      <div className="flex items-center gap-2 min-w-0">
                        <PackageIcon
                          name={item.kind === 'app' ? item.name.replace(/\.app$/, '') : item.name}
                          isCask={item.kind === 'cask'}
                          className="size-5"
                        />
                        <div className="min-w-0">
                          <div className="font-medium wrap-anywhere">{labelOf(item)}</div>
                          <Where item={item} />
                          {item.neededBy.length > 0 && (
                            <div className="text-xs text-warning">
                              {t('duplicates.neededBy', { names: item.neededBy.join(', ') })}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="hidden @2xl:table-cell">
                      <KindBadge item={item} />
                      {item.linked && <span className="badge badge-sm badge-ghost ml-1">{t('duplicates.linked')}</span>}
                    </td>
                    <td className="hidden @xl:table-cell font-mono text-xs truncate" title={item.version}>
                      {item.version}
                    </td>
                    <td className="font-mono text-xs text-right whitespace-nowrap">{formatBytes(item.sizeBytes)}</td>
                    <td className="text-right">
                      {group.judged && (
                        <button
                          data-guide="duplicates-keep"
                          type="button"
                          className="btn btn-xs"
                          disabled={!canKeep(group, index) || working.value !== null}
                          aria-label={`${t('duplicates.keep')}: ${labelOf(item)}`}
                          title={canKeep(group, index) ? undefined : t('duplicates.keepBlocked')}
                          onClick={() => void keep(group, index)}
                        >
                          {working.value === group.id ? (
                            <span className="loading loading-spinner loading-xs" />
                          ) : (
                            t('duplicates.keep')
                          )}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableShell>
            {!group.judged && <p className="text-sm text-base-content/70">{t('duplicates.cantJudge')}</p>}
          </section>
        )
      })}
    </section>
  )
}
