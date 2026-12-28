import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { api, type ArmMoveReport, type ArmMoveSize, type InstallPreview as InstallPreviewData } from '../lib/api'
import { useJobs } from '../context/JobsContext'
import { useConfirm } from '../context/ConfirmContext'
import { bump } from '../context/RefreshSignal'
import { CheckIcon, DownloadIcon } from './Icons'
import CopyCommand from './CopyCommand'
import ErrorAlert from './ErrorAlert'
import PlanGroup from './PlanGroup'
import AskMeadowButton from './AskMeadowButton'
import { SKIP_KEYS } from './MoveToNewMac'

/** Where the Brewfile is shown and copied from: names only, no secrets. */
function Brewfile({ text }: { text: string }) {
  const { t } = useTranslation()
  return <CopyCommand label={t('armMove.brewfileLabel')} text={text} />
}

/**
 * Maintenance > Doctor: an Intel Homebrew still in /usr/local on an Apple
 * Silicon Mac. It lists what that Homebrew has, shows what installing the same
 * with the Apple Silicon one would do (which formulae have arm64 bottles), and
 * installs it through the normal confirm and job queue. Removing the old
 * Homebrew is never done here: the commands are for Terminal.
 */
export default function ArmMoveCard() {
  const { t } = useTranslation()
  const { runAction } = useJobs()
  const confirm = useConfirm()

  const report = useSignal<ArmMoveReport | null>(null)
  const open = useSignal(false)
  const preview = useSignal<InstallPreviewData | null>(null)
  const previewing = useSignal(false)
  const previewError = useSignal<string | null>(null)
  const size = useSignal<ArmMoveSize | null>(null)
  const sizing = useSignal(false)
  const working = useSignal(false)
  const done = useSignal<'ok' | 'failed' | null>(null)

  async function load() {
    try {
      report.value = await api.armMove()
    } catch {
      // Nothing to show if the look fails: the card stays out of the way.
    }
  }
  useSignalEffect(() => untracked(() => void load()))

  const r = report.value
  if (!r || !r.applicable || !r.detected) return null

  const plan = r.plan
  const toInstall = plan ? plan.install.length + plan.other.length : 0
  const bottleOf = new Map(r.bottles.map((b) => [b.name, b.state]))
  const onRequest = r.formulae.filter((f) => f.onRequest)
  const deps = r.formulae.filter((f) => !f.onRequest)
  const installCmd = r.commands.find((c) => c.kind === 'installBrew')
  const removeCmds = r.commands.filter((c) => c.kind !== 'installBrew')

  async function showSize() {
    previewing.value = true
    previewError.value = null
    try {
      preview.value = await api.previewArmMove()
    } catch (e) {
      previewError.value = String(e)
    } finally {
      previewing.value = false
    }
  }

  async function measure() {
    sizing.value = true
    try {
      size.value = await api.armMoveSize()
    } catch {
      size.value = null
    } finally {
      sizing.value = false
    }
  }

  async function install() {
    const { ok } = await confirm({
      title: t('armMove.confirmTitle', { count: toInstall }),
      body: t('armMove.confirmBody', { prefix: r!.nativePrefix, intel: r!.prefix }),
      confirmLabel: t('armMove.confirmLabel'),
    })
    if (!ok) return
    working.value = true
    done.value = null
    try {
      const job = await runAction(() => api.startArmMove())
      done.value = job.status === 'success' ? 'ok' : 'failed'
      bump()
      await load()
    } finally {
      working.value = false
    }
  }

  const askDetail = `${t('armMove.detected', {
    prefix: r.prefix,
    formulae: onRequest.length,
    casks: r.casks.length,
    taps: r.taps.length,
  })}\n${r.brew ? t('armMove.meadUses', { brew: r.brew }) : ''}\n${r.pathBrew ? t('armMove.terminalRuns', { brew: r.pathBrew }) : ''}`

  return (
    <section
      aria-labelledby="arm-move-title"
      data-guide="maintenance-arm-move"
      className="rounded-box border border-base-300 border-l-4 border-l-warning bg-base-200 shadow-card p-4 space-y-3"
    >
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0 space-y-1">
          <h2 id="arm-move-title" className="text-sm font-semibold">
            {t('armMove.title')}
          </h2>
          <p className="text-sm">
            {t('armMove.detected', {
              prefix: r.prefix,
              formulae: onRequest.length,
              casks: r.casks.length,
              taps: r.taps.length,
            })}
          </p>
          <p className="text-xs text-base-content/70">{t('armMove.why')}</p>
        </div>
        <AskMeadowButton item={{ label: t('armMove.attach'), detail: askDetail }} question={t('armMove.ask')} />
        <button
          data-guide="maintenance-arm-move-plan"
          type="button"
          className="btn btn-sm shrink-0"
          aria-expanded={open.value}
          aria-controls="arm-move-steps"
          onClick={() => (open.value = !open.value)}
        >
          {open.value ? t('armMove.hide') : t('armMove.plan')}
        </button>
      </div>

      {open.value && (
        <div id="arm-move-steps" className="space-y-5">
          <ul className="text-xs text-base-content/70 space-y-0.5" aria-label={t('armMove.whichLabel')}>
            {r.brew ? <li>{t('armMove.meadUses', { brew: r.brew })}</li> : <li>{t('armMove.meadUsesNone')}</li>}
            {r.pathBrew && <li>{t('armMove.terminalRuns', { brew: r.pathBrew })}</li>}
            {r.terminalIntel && !r.usingIntel && <li>{t('armMove.pathOrder')}</li>}
          </ul>

          <div className="space-y-2">
            <h3 className="text-sm font-semibold">{t('armMove.step1')}</h3>
            <PlanGroup title={t('armMove.formulae', { count: onRequest.length })} note={t('armMove.formulaeNote')}>
              {onRequest.map((f) => (
                <li key={f.name} className="flex items-center gap-2 text-xs">
                  <span className="font-mono break-all">{f.name}</span>
                  <span className="text-base-content/60">{f.version}</span>
                </li>
              ))}
            </PlanGroup>
            {deps.length > 0 && (
              <p className="text-xs text-base-content/70">{t('armMove.dependencies', { count: deps.length })}</p>
            )}
            {r.casks.length > 0 && (
              <PlanGroup title={t('armMove.casks', { count: r.casks.length })}>
                {r.casks.map((c) => (
                  <li key={c.name} className="font-mono text-xs break-all">
                    {c.name}
                  </li>
                ))}
              </PlanGroup>
            )}
            {r.taps.length > 0 && (
              <PlanGroup title={t('armMove.taps', { count: r.taps.length })}>
                {r.taps.map((tap) => (
                  <li key={tap} className="font-mono text-xs break-all">
                    {tap}
                  </li>
                ))}
              </PlanGroup>
            )}
            <Brewfile text={r.brewfile} />
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-semibold">{t('armMove.step2')}</h3>
            {!r.ready && (
              <div className="space-y-2">
                <p role="note" className="text-sm">
                  {t(r.usingIntel ? 'armMove.notReadyIntel' : 'armMove.notReady', { prefix: r.nativePrefix })}
                </p>
                {installCmd && <CopyCommand label={t('armMove.cmd.installBrew')} text={installCmd.text} />}
              </div>
            )}
            {r.ready && r.planError && <ErrorAlert title={t('armMove.planFailed')} message={r.planError} bee={false} />}
            {r.ready && plan && (
              <div className="space-y-2">
                <PlanGroup title={t('armMove.toInstall', { count: plan.install.length })}>
                  {plan.install.map((i) => {
                    const state = bottleOf.get(i.name)
                    return (
                      <li key={`${i.cask}:${i.name}`} className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="badge badge-sm badge-ghost">{i.cask ? 'cask' : 'brew'}</span>
                        <span className="font-mono break-all">{i.name}</span>
                        {state === 'bottle' && <span className="text-success">{t('armMove.bottle')}</span>}
                        {state === 'source' && <span className="text-warning">{t('armMove.source')}</span>}
                      </li>
                    )
                  })}
                </PlanGroup>
                {plan.present.length > 0 && (
                  <PlanGroup title={t('armMove.present', { count: plan.present.length })}>
                    {plan.present.map((i) => (
                      <li key={`${i.cask}:${i.name}`} className="font-mono text-xs break-all">
                        {i.name}
                      </li>
                    ))}
                  </PlanGroup>
                )}
                {plan.skipped.length > 0 && (
                  <PlanGroup title={t('armMove.skipped', { count: plan.skipped.length })}>
                    {plan.skipped.map((i) => (
                      <li key={`${i.cask}:${i.name}`} className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono break-all">{i.name}</span>
                        <span className="text-base-content/70">
                          {t(SKIP_KEYS[i.reason] ?? 'moveMac.skipUnavailable')}
                        </span>
                      </li>
                    ))}
                  </PlanGroup>
                )}
                {plan.tapsToAdd.length > 0 && (
                  <PlanGroup
                    title={t('armMove.tapsToAdd', { count: plan.tapsToAdd.length })}
                    note={t('moveMac.tapNote')}
                  >
                    {plan.tapsToAdd.map((tap) => (
                      <li key={tap} className="font-mono text-xs break-all">
                        {tap}
                      </li>
                    ))}
                  </PlanGroup>
                )}
                {r.bottles.length > 0 && (
                  <p className="text-xs text-base-content/70">
                    {t('armMove.bottleSummary', {
                      bottle: r.bottles.length - r.buildFromSource,
                      source: r.buildFromSource,
                    })}
                  </p>
                )}
                {r.casks.length > 0 && <p className="text-xs text-base-content/70">{t('armMove.adoptNote')}</p>}

                {toInstall > 0 ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={previewing.value}
                      onClick={() => void showSize()}
                    >
                      {previewing.value && <span className="loading loading-spinner loading-xs" />}
                      {t('armMove.showSize')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={working.value}
                      onClick={() => void install()}
                    >
                      {working.value ? (
                        <span className="loading loading-spinner loading-xs" />
                      ) : (
                        <DownloadIcon className="size-4" />
                      )}
                      {t('armMove.install', { count: toInstall })}
                    </button>
                  </div>
                ) : (
                  <p className="text-sm text-base-content/70">{t('armMove.nothingToInstall')}</p>
                )}
                {preview.value && (
                  <p role="status" className="text-xs">
                    {t('armMove.sizeResult', {
                      download: preview.value.download.human || '?',
                      disk: preview.value.onDisk.human || '?',
                    })}
                  </p>
                )}
                {previewError.value && (
                  <p role="alert" className="text-xs text-error">
                    {previewError.value}
                  </p>
                )}
                {done.value && (
                  <p
                    role={done.value === 'ok' ? 'status' : 'alert'}
                    className={`text-sm ${done.value === 'ok' ? 'text-success' : 'text-error'}`}
                  >
                    {done.value === 'ok' && <CheckIcon className="size-4 inline mr-1" />}
                    {t(done.value === 'ok' ? 'armMove.doneOk' : 'armMove.doneFailed')}
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-semibold">{t('armMove.step3')}</h3>
            <p className="text-xs text-base-content/70">{t('armMove.removeIntro')}</p>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn btn-sm" disabled={sizing.value} onClick={() => void measure()}>
                {sizing.value && <span className="loading loading-spinner loading-xs" />}
                {t('armMove.measure')}
              </button>
              {size.value && (
                <span role="status" className="text-xs">
                  {t('armMove.sizeUses', { size: size.value.human })}
                </span>
              )}
            </div>
            {removeCmds.map((c) => (
              <CopyCommand key={c.kind} label={t(`armMove.cmd.${c.kind}`, { prefix: r.prefix })} text={c.text} />
            ))}
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-semibold">{t('armMove.step4')}</h3>
            {r.shellRemove.length > 0 ? (
              <div className="space-y-1">
                <p className="text-xs text-base-content/70">{t('armMove.shellRemove')}</p>
                <ul className="space-y-1">
                  {r.shellRemove.map((l) => (
                    <li key={`${l.file}:${l.number}`} className="text-xs">
                      <span className="text-base-content/70">
                        {t('armMove.shellAt', { file: l.file, line: l.number })}
                      </span>
                      <code className="block rounded-box bg-floor px-3 py-1.5 font-mono break-all">{l.text}</code>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-xs text-base-content/70">{t('armMove.shellNone')}</p>
            )}
            {r.shellAdd.present ? (
              <p className="text-xs text-base-content/70">{t('armMove.shellPresent')}</p>
            ) : (
              <CopyCommand label={t('armMove.shellAdd', { file: r.shellAdd.file })} text={r.shellAdd.line} />
            )}
          </div>
        </div>
      )}
    </section>
  )
}
