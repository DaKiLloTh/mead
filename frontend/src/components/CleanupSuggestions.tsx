import { untracked, useComputed, useSignal, useSignalEffect } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { api, type CleanupReport } from '../lib/api'
import { bump } from '../context/RefreshSignal'
import { useConfirm } from '../context/ConfirmContext'
import { excludedPhrase, reasonPhrase, sourceKey, suggestionKey } from '../lib/cleanupText'
import { useUninstallMany } from '../lib/useUninstall'
import { RefreshIcon, TrashIcon } from './Icons'
import ErrorAlert from './ErrorAlert'
import LoadingRow from './LoadingRow'
import StatusBanner from './StatusBanner'
import TableShell from './TableShell'
import TypeBadge from './TypeBadge'

const formatSize = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KiB', 'MiB', 'GiB', 'TiB']
  let n = bytes / 1024
  let i = 0
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024
    i++
  }
  return `${n.toFixed(1)} ${units[i]}`
}

const date = (unix: number) => new Date(unix * 1000).toLocaleDateString(undefined, { dateStyle: 'medium' })

/**
 * Packages worth removing, from evidence of use rather than age alone. It only
 * suggests: nothing goes until the user picks packages and confirms, and the
 * removal is the normal uninstall, so it shows in the job console and History.
 */
export default function CleanupSuggestions() {
  const { t } = useTranslation()
  const confirm = useConfirm()
  const uninstallMany = useUninstallMany()
  const report = useSignal<CleanupReport | null>(null)
  const loading = useSignal(false)
  const error = useSignal<string | null>(null)
  const selected = useSignal<Set<string>>(new Set())
  const removing = useSignal(false)

  async function load() {
    loading.value = true
    error.value = null
    try {
      report.value = await api.cleanupSuggestions()
      selected.value = new Set()
    } catch (e) {
      error.value = String(e)
    } finally {
      loading.value = false
    }
  }

  useSignalEffect(() => untracked(() => void load()))

  const suggestions = useComputed(() => report.value?.suggestions ?? [])
  const chosen = useComputed(() => suggestions.value.filter((s) => selected.value.has(suggestionKey(s))))
  const chosenBytes = useComputed(() => chosen.value.reduce((sum, s) => sum + s.sizeBytes, 0))

  function toggle(key: string) {
    const next = new Set(selected.value)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    selected.value = next
  }

  function toggleAll() {
    selected.value =
      selected.value.size === suggestions.value.length ? new Set() : new Set(suggestions.value.map(suggestionKey))
  }

  async function removeChosen() {
    const targets = chosen.value
    if (targets.length === 0) return
    const { ok } = await confirm({
      title: t('cleanupSuggestions.confirmTitle'),
      body: t('cleanupSuggestions.confirmBody', {
        names: targets.map((s) => s.name).join(', '),
        n: targets.length,
        size: formatSize(chosenBytes.value),
      }),
      danger: true,
      confirmLabel: t('cleanupSuggestions.confirmLabel'),
    })
    if (!ok) return
    removing.value = true
    try {
      await uninstallMany(
        targets.map((s) => ({ name: s.name, isCask: s.isCask, zap: false })),
        (names) => ({
          title: t('installed.elevateUninstallTitle'),
          body: t('installed.elevateBulkUninstallBody', { names: names.join(', ') }),
          confirmLabel: t('installed.elevateUninstallConfirmLabel'),
        })
      )
    } finally {
      removing.value = false
    }
    bump()
    await load()
  }

  const r = report.value
  const busy = loading.value || removing.value
  return (
    <section className="space-y-3" aria-labelledby="cleanup-suggestions-title">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="cleanup-suggestions-title" className="font-semibold">
            {t('cleanupSuggestions.title')}
          </h2>
          <p className="text-sm text-base-content/70">{t('cleanupSuggestions.intro')}</p>
        </div>
        <button type="button" className="btn btn-xs shrink-0" disabled={busy} onClick={() => void load()}>
          {loading.value ? (
            <span className="loading loading-spinner loading-xs" />
          ) : (
            <RefreshIcon className="size-3.5" />
          )}
          {t('cleanupSuggestions.checkAgain')}
        </button>
      </div>

      {loading.value && !r && <LoadingRow bee={false}>{t('cleanupSuggestions.checking')}</LoadingRow>}
      {error.value && (
        <ErrorAlert
          title={t('cleanupSuggestions.error')}
          message={error.value}
          bee={false}
          onRetry={() => void load()}
        />
      )}

      {r && r.suggestions.length === 0 && (
        <StatusBanner tone="ok" title={t('cleanupSuggestions.noneTitle')}>
          {t('cleanupSuggestions.noneBody')}
        </StatusBanner>
      )}

      {r && r.suggestions.length > 0 && (
        <>
          <div className="stats border border-base-300 bg-base-200 shadow-card">
            <div className="stat py-3">
              <div className="stat-title text-(--text-muted) opacity-100 text-[11px] font-semibold uppercase tracking-[0.09em]">
                {t('cleanupSuggestions.couldFree')}
              </div>
              <div className="stat-value text-3xl">{r.totalHuman}</div>
              <div className="stat-desc text-(--text-muted) opacity-100">
                {t('cleanupSuggestions.suggestionCount', { n: r.suggestions.length })}
                {' · '}
                {chosen.value.length > 0
                  ? t('cleanupSuggestions.selectedCount', {
                      n: chosen.value.length,
                      size: formatSize(chosenBytes.value),
                    })
                  : t('cleanupSuggestions.nothingSelected')}
              </div>
            </div>
          </div>

          <TableShell colgroup={[<col className="w-8" />, <col />, <col className="w-20" />, <col className="w-24" />]}>
            <thead>
              <tr>
                <th>
                  <input
                    type="checkbox"
                    className="checkbox checkbox-sm"
                    aria-label={t('cleanupSuggestions.selectAll')}
                    checked={selected.value.size === r.suggestions.length}
                    onChange={toggleAll}
                  />
                </th>
                <th>{t('maintenance.colName')}</th>
                <th>{t('maintenance.colType')}</th>
                <th className="text-right">{t('maintenance.colSize')}</th>
              </tr>
            </thead>
            <tbody>
              {r.suggestions.map((s) => {
                const key = suggestionKey(s)
                const reason = reasonPhrase(s, r.generatedAt)
                const source = sourceKey(s)
                return (
                  <tr key={key}>
                    <td>
                      <input
                        type="checkbox"
                        className="checkbox checkbox-sm"
                        aria-label={t('cleanupSuggestions.select', { name: s.name })}
                        checked={selected.value.has(key)}
                        onChange={() => toggle(key)}
                      />
                    </td>
                    <td className="min-w-0">
                      <div className="font-medium truncate">{s.name}</div>
                      <div className="text-sm">{t(reason.key, reason.params)}</div>
                      <div className="text-xs text-(--text-muted)">
                        {s.installedAt > 0 && t('cleanupSuggestions.installedOn', { date: date(s.installedAt) })}
                        {source &&
                          ` · ${t('cleanupSuggestions.lastUsed', { date: date(s.lastUsedAt), source: t(source) })}`}
                      </div>
                    </td>
                    <td>
                      <TypeBadge isCask={s.isCask} />
                    </td>
                    <td className="text-right font-mono text-xs">{s.sizeHuman}</td>
                  </tr>
                )
              })}
            </tbody>
          </TableShell>

          <div className="flex items-center justify-end">
            <button
              type="button"
              className="btn btn-sm btn-error"
              disabled={chosen.value.length === 0 || busy}
              onClick={() => void removeChosen()}
            >
              {removing.value ? (
                <span className="loading loading-spinner loading-xs" />
              ) : (
                <TrashIcon className="size-4" />
              )}
              <span>{t('cleanupSuggestions.removeSelected')}</span>
              {chosen.value.length > 0 && <span>({chosen.value.length})</span>}
            </button>
          </div>
        </>
      )}

      {r && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">{t('cleanupSuggestions.howTitle')}</summary>
          <div className="mt-2 space-y-2 text-base-content/70">
            <p>{t('cleanupSuggestions.howBody')}</p>
            {!r.spotlight && <p>{t('cleanupSuggestions.noSpotlight')}</p>}
            {r.noEvidence > 0 && <p>{t('cleanupSuggestions.noEvidence', { n: r.noEvidence })}</p>}
            {r.excluded.length > 0 && (
              <div>
                <div className="font-medium text-base-content">
                  {t('cleanupSuggestions.leftOut', { n: r.excluded.length })}
                </div>
                <ul className="list-disc pl-5">
                  {r.excluded.map((e) => {
                    const phrase = excludedPhrase(e)
                    return (
                      <li key={suggestionKey(e)}>
                        {e.name}: {t(phrase.key, phrase.params)}
                      </li>
                    )
                  })}
                </ul>
              </div>
            )}
          </div>
        </details>
      )}
    </section>
  )
}
