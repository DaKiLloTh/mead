import { untracked, useComputed, useSignal, useSignalEffect } from '@preact/signals'
import type { ComponentChildren } from 'preact'
import { useTranslation } from 'react-i18next'
import { api, type ResetTarget } from '../lib/api'
import { useConfirm } from '../context/ConfirmContext'
import { installedPackagesSignal } from '../context/InstalledPackagesSignal'
import { useJobs } from '../context/JobsContext'
import { bump } from '../context/RefreshSignal'
import BrokenCasksCard from './BrokenCasksCard'
import BrokenPackagesCard from './BrokenPackagesCard'

type Repair = 'taps' | 'setup' | 'reset'

const HOMEBREW = 'homebrew'
const EVERYTHING = ''

interface CardProps {
  title: string
  body: string
  /** What brew printed, once it has run. */
  output?: string
  children: ComponentChildren
}

function RepairCard({ title, body, output, children }: CardProps) {
  return (
    <section className="rounded-box border border-base-300 bg-base-200 shadow-card p-4 space-y-3">
      <div>
        <h2 className="font-semibold">{title}</h2>
        <p className="text-sm text-base-content/70">{body}</p>
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
      {output && <pre className="max-h-64 overflow-auto rounded-box bg-base-200 p-3 text-xs">{output}</pre>}
    </section>
  )
}

/** Fixes for a broken Homebrew, the one that can delete work last. */
export default function RepairTab() {
  const { t } = useTranslation()
  const { runAction, notify, activeCount } = useJobs()
  const confirm = useConfirm()
  const running = useSignal<Repair | null>(null)
  const result = useSignal<{ repair: Repair; output: string } | null>(null)
  const formula = useSignal('')
  const target = useSignal(EVERYTHING)
  const targets = useSignal<ResetTarget[]>([])

  const withSetup = useComputed(() =>
    (installedPackagesSignal.value.packages ?? []).filter((p) => p.hasSetup && !p.isCask).map((p) => p.name)
  )

  async function loadTargets(): Promise<ResetTarget[]> {
    targets.value = (await api.resetTargets()) ?? []
    return targets.value
  }

  // For the list of taps. Choosing Reset looks again, and reports any error.
  useSignalEffect(() => untracked(() => void loadTargets().catch(() => {})))

  async function run(repair: Repair, action: () => Promise<string>) {
    running.value = repair
    result.value = null
    const job = await runAction(action)
    const lines = job.lines.map((l) => l.text)
    result.value = { repair, output: lines.join('\n') || job.error || '' }
    running.value = null
    bump()
  }

  const nameOf = (name: string) => (name === HOMEBREW ? 'Homebrew' : name)

  async function reset() {
    running.value = 'reset'
    let chosen: ResetTarget[]
    try {
      const all = await loadTargets()
      chosen = target.value === EVERYTHING ? all : all.filter((r) => r.name === target.value)
    } catch (e) {
      notify('error', String(e))
      return
    } finally {
      running.value = null
    }
    if (chosen.length === 0) return
    const changed = chosen.filter((r) => r.hasChanges).map((r) => nameOf(r.name))
    const { ok } = await confirm({
      title: t('maintenance.confirmResetTitle', {
        name: chosen.length === 1 ? nameOf(chosen[0].name) : t('maintenance.repairResetAll'),
      }),
      body:
        changed.length > 0
          ? t('maintenance.confirmResetLoses', { names: changed.join('\n') })
          : t('maintenance.confirmResetBody'),
      confirmLabel: t('maintenance.confirmResetLabel'),
      danger: true,
      checkboxes: changed.length > 0 ? [{ label: t('maintenance.confirmResetDelete'), required: true }] : [],
    })
    if (!ok) return
    const names = chosen.map((r) => r.name)
    await run('reset', () => api.resetHomebrew(names, changed.length > 0))
  }

  const busy = running.value !== null || activeCount > 0
  const spinner = (repair: Repair) =>
    running.value === repair && <span className="loading loading-spinner loading-xs" />
  const outputOf = (repair: Repair) => (result.value?.repair === repair ? result.value.output : undefined)

  return (
    <div className="space-y-3">
      {activeCount > 0 && running.value === null && (
        <p className="text-sm text-base-content/70">{t('maintenance.repairBusy')}</p>
      )}
      <BrokenPackagesCard disabled={busy} />
      <BrokenCasksCard disabled={busy} />
      <RepairCard
        title={t('maintenance.repairTapsTitle')}
        body={t('maintenance.repairTapsBody')}
        output={outputOf('taps')}
      >
        <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void run('taps', api.repairTaps)}>
          {spinner('taps')} {t('maintenance.repairTapsTitle')}
        </button>
      </RepairCard>
      <RepairCard
        title={t('maintenance.repairSetupTitle')}
        body={t('maintenance.repairSetupBody')}
        output={outputOf('setup')}
      >
        <select
          className="select select-sm w-60"
          aria-label={t('maintenance.repairSetupPick')}
          value={formula.value}
          disabled={busy || withSetup.value.length === 0}
          onChange={(e) => (formula.value = e.currentTarget.value)}
        >
          <option value="">{t('maintenance.repairSetupPick')}</option>
          {withSetup.value.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn btn-sm"
          disabled={busy || !formula.value}
          onClick={() => void run('setup', () => api.runSetup(formula.value))}
        >
          {spinner('setup')} {t('maintenance.repairSetupTitle')}
        </button>
      </RepairCard>
      <RepairCard
        title={t('maintenance.repairResetTitle')}
        body={t('maintenance.repairResetBody')}
        output={outputOf('reset')}
      >
        <select
          className="select select-sm w-60"
          aria-label={t('maintenance.repairResetPick')}
          value={target.value}
          disabled={busy}
          onChange={(e) => (target.value = e.currentTarget.value)}
        >
          <option value={EVERYTHING}>{t('maintenance.repairResetAll')}</option>
          {targets.value.map((r) => (
            <option key={r.name} value={r.name}>
              {r.name === HOMEBREW ? t('maintenance.repairResetOnly') : r.name}
            </option>
          ))}
        </select>
        <button type="button" className="btn btn-sm btn-error" disabled={busy} onClick={() => void reset()}>
          {spinner('reset')} {t('maintenance.confirmResetLabel')}
        </button>
      </RepairCard>
    </div>
  )
}
