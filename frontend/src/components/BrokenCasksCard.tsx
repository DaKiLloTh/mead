import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { useConfirm } from '../context/ConfirmContext'
import { useJobs } from '../context/JobsContext'
import { bump } from '../context/RefreshSignal'
import { api, type CaskCheck, type CaskIssue } from '../lib/api'
import ErrorAlert from './ErrorAlert'

/** Whether a cask is really broken. A different version, or an app that updated itself to a new name, is only shown. */
export const isBroken = (i: CaskIssue) => !i.skipped && i.kind !== 'version-differs' && i.kind !== 'renamed'

/** The name of the app that took a renamed cask's place, such as "Alfred 6.app". */
const appName = (issue: CaskIssue) => (issue.renamedTo ?? '').split('/').pop() ?? ''

/** Why a cask is listed, in words. */
function reason(issue: CaskIssue, t: TFunction): string {
  switch (issue.kind) {
    case 'missing-app':
      return t('maintenance.casksMissingApp', { folder: issue.folder })
    case 'missing-pkg':
      return t('maintenance.casksMissingPkg')
    case 'renamed':
      return t('maintenance.casksRenamed', {
        app: appName(issue),
        version: issue.onDisk ? ` (${issue.onDisk})` : '',
      })
    case 'incomplete':
      return t('maintenance.casksIncomplete')
    default:
      return t('maintenance.casksVersion', { onDisk: issue.onDisk, expected: issue.expected })
  }
}

/**
 * Finds casks that Homebrew still lists whose app was deleted by hand or that an
 * update left half done, and reinstalls them or removes their entry. Part of Repair.
 */
export default function BrokenCasksCard({ disabled }: { disabled: boolean }) {
  const { t } = useTranslation()
  const { runAction } = useJobs()
  const confirm = useConfirm()
  const result = useSignal<CaskCheck | null>(null)
  const busy = useSignal(false)
  const error = useSignal<string | null>(null)

  async function check() {
    busy.value = true
    error.value = null
    try {
      result.value = await api.checkCasks()
    } catch (e) {
      error.value = String(e)
    } finally {
      busy.value = false
    }
  }

  // It only reads files, so it looks as soon as the tab opens.
  useSignalEffect(() => untracked(() => void check()))

  async function reinstall(issues: CaskIssue[]) {
    const { ok } = await confirm({
      title: t('maintenance.casksConfirmReinstallTitle', {
        name: issues.length === 1 ? issues[0].name : issues.length,
      }),
      body: t('maintenance.casksConfirmReinstallBody', { names: issues.map((i) => i.name).join('\n') }),
      confirmLabel: t('common.reinstall'),
    })
    if (!ok) return
    busy.value = true
    try {
      for (const issue of issues) await runAction(() => api.reinstall(issue.name, true))
      bump()
    } finally {
      busy.value = false
    }
    await check()
  }

  async function remove(issue: CaskIssue) {
    const steps = issue.uninstallSteps ?? []
    const { ok, checked } = await confirm({
      title: t('maintenance.casksConfirmRemoveTitle', { name: issue.name }),
      body: [
        t('maintenance.casksConfirmRemoveBody'),
        steps.length > 0 ? t('maintenance.casksConfirmRemoveSteps', { steps: steps.join('\n') }) : '',
      ]
        .filter(Boolean)
        .join('\n\n'),
      confirmLabel: t('maintenance.casksRemove'),
      danger: true,
      checkboxes: [{ label: t('maintenance.casksForce') }],
    })
    if (!ok) return
    busy.value = true
    try {
      await runAction(() => api.uninstall(issue.name, true, false, checked[0] === true))
      bump()
    } finally {
      busy.value = false
    }
    await check()
  }

  async function removeEntry(issue: CaskIssue) {
    const { ok } = await confirm({
      title: t('maintenance.casksEntryConfirmTitle', { name: issue.name }),
      body: t('maintenance.casksEntryConfirmBody', { name: issue.name, app: appName(issue) }),
      confirmLabel: t('maintenance.casksRemove'),
    })
    if (!ok) return
    busy.value = true
    try {
      await runAction(() => api.removeCaskEntry(issue.name))
      bump()
    } finally {
      busy.value = false
    }
    await check()
  }

  async function skip(issue: CaskIssue, on: boolean) {
    try {
      await api.setCaskSkipped(issue.name, on)
    } catch (e) {
      error.value = String(e)
    }
    await check()
  }

  const issues = result.value?.issues ?? []
  const active = issues.filter((i) => !i.skipped)
  const skipped = issues.filter((i) => i.skipped)
  // Reinstalling puts a deleted app back. A different version on disk isn't a reason to.
  const reinstallable = active.filter((i) => isBroken(i))
  const off = disabled || busy.value
  return (
    <section className="rounded-box border border-base-300 bg-base-200 shadow-card p-4 space-y-3">
      <div>
        <h2 className="font-semibold">{t('maintenance.casksTitle')}</h2>
        <p className="text-sm text-base-content/70">{t('maintenance.casksBody')}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          data-guide="casks-check"
          type="button"
          className="btn btn-sm"
          disabled={busy.value}
          onClick={() => void check()}
        >
          {busy.value && <span className="loading loading-spinner loading-xs" />} {t('maintenance.casksCheck')}
        </button>
        {reinstallable.length > 1 && (
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={off}
            onClick={() => void reinstall(reinstallable)}
          >
            {t('maintenance.brokenReinstallAll')}
          </button>
        )}
      </div>
      {error.value && (
        <ErrorAlert title={t('maintenance.casksError')} message={error.value} className="text-sm" bee={false} />
      )}
      {result.value && active.length === 0 && (
        <div role="status" className="alert alert-success alert-soft text-sm">
          {t('maintenance.casksNone', { count: result.value.checked })}
        </div>
      )}
      {active.length > 0 && (
        <ul
          aria-label={t('maintenance.casksTitle')}
          className="divide-y divide-base-300 rounded-box border border-base-300"
        >
          {active.map((i) => (
            <li key={i.name} className="flex flex-wrap items-start gap-3 p-3">
              <div className="min-w-0 flex-1">
                <div className="font-medium">
                  {i.name} <span className="font-mono text-xs text-base-content/60">{i.version}</span>
                </div>
                <div className="text-xs text-base-content/70">{reason(i, t)}</div>
                {(i.missing ?? []).map((m) => (
                  <div key={m} className="font-mono text-xs truncate" title={m}>
                    {m}
                  </div>
                ))}
              </div>
              {i.kind === 'renamed' ? (
                <RenamedChoices
                  issue={i}
                  off={off}
                  onReinstall={() => void reinstall([i])}
                  onRemove={() => void removeEntry(i)}
                  onSkip={() => void skip(i, true)}
                />
              ) : (
                <div className="flex flex-wrap gap-2">
                  <button
                    data-guide="casks-row-reinstall"
                    type="button"
                    className="btn btn-xs"
                    disabled={off}
                    aria-label={`${t('common.reinstall')} ${i.name}`}
                    onClick={() => void reinstall([i])}
                  >
                    {t('common.reinstall')}
                  </button>
                  {isBroken(i) && (
                    <button
                      data-guide="casks-row-remove"
                      type="button"
                      className="btn btn-xs"
                      disabled={off}
                      aria-label={`${t('maintenance.casksRemove')} ${i.name}`}
                      onClick={() => void remove(i)}
                    >
                      {t('maintenance.casksRemove')}
                    </button>
                  )}
                  <button
                    data-guide="casks-row-skip"
                    type="button"
                    className="btn btn-xs btn-ghost"
                    disabled={off}
                    aria-label={`${t('maintenance.casksSkip')} ${i.name}`}
                    title={t('maintenance.casksSkipHint')}
                    onClick={() => void skip(i, true)}
                  >
                    {t('maintenance.casksSkip')}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {skipped.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer">{t('maintenance.casksSkipped', { count: skipped.length })}</summary>
          <ul className="mt-2 space-y-1">
            {skipped.map((i) => (
              <li key={i.name} className="flex items-center justify-between gap-3">
                <span className="min-w-0 truncate">
                  {i.name} <span className="text-xs text-base-content/60">{reason(i, t)}</span>
                </span>
                <button
                  type="button"
                  className="btn btn-xs btn-ghost"
                  disabled={off}
                  aria-label={`${t('maintenance.casksStopSkipping')} ${i.name}`}
                  onClick={() => void skip(i, false)}
                >
                  {t('maintenance.casksStopSkipping')}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

/**
 * What to do about an app that updated itself under a new name. The three
 * choices look the same and each says in one line what it does, so the person
 * picks: nothing is suggested.
 */
function RenamedChoices({
  issue,
  off,
  onReinstall,
  onRemove,
  onSkip,
}: {
  issue: CaskIssue
  off: boolean
  onReinstall: () => void
  onRemove: () => void
  onSkip: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className="flex w-full flex-col gap-2">
      {issue.caskMatches && (
        <div className="text-xs">{t('maintenance.casksCaughtUp', { version: issue.caskVersion })}</div>
      )}
      {!issue.canRemoveEntry && issue.entryBlocker && (
        <div className="text-xs text-base-content/70">
          {t('maintenance.casksEntryBlocked', { file: issue.entryBlocker })}
        </div>
      )}
      <ul className="flex flex-wrap gap-x-6 gap-y-2">
        <li className="flex max-w-56 flex-col items-start gap-1">
          <button
            data-guide="casks-row-reinstall"
            type="button"
            className="btn btn-xs"
            disabled={off}
            aria-label={`${t('common.reinstall')} ${issue.name}`}
            onClick={onReinstall}
          >
            {t('common.reinstall')}
          </button>
          <span className="text-xs text-base-content/70">{t('maintenance.casksOptionReinstall')}</span>
        </li>
        {issue.canRemoveEntry && (
          <li className="flex max-w-56 flex-col items-start gap-1">
            <button
              data-guide="casks-row-remove-entry"
              type="button"
              className="btn btn-xs"
              disabled={off}
              aria-label={`${t('maintenance.casksRemove')} ${issue.name}`}
              onClick={onRemove}
            >
              {t('maintenance.casksRemove')}
            </button>
            <span className="text-xs text-base-content/70">{t('maintenance.casksOptionRemove')}</span>
          </li>
        )}
        <li className="flex max-w-56 flex-col items-start gap-1">
          <button
            data-guide="casks-row-skip"
            type="button"
            className="btn btn-xs"
            disabled={off}
            aria-label={`${t('maintenance.casksSkip')} ${issue.name}`}
            onClick={onSkip}
          >
            {t('maintenance.casksSkip')}
          </button>
          <span className="text-xs text-base-content/70">{t('maintenance.casksOptionSkip')}</span>
        </li>
      </ul>
    </div>
  )
}
