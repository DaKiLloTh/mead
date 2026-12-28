import { useComputed, useSignal, useSignalEffect } from '@preact/signals'
import { useSignalRef } from '@preact/signals/utils'
import { useTranslation } from 'react-i18next'
import { jobsSignal, selectedJobIdSignal, useJobs } from '../context/JobsContext'
import { useConfirm } from '../context/ConfirmContext'
import { duration } from '../lib/format'
import { api } from '../lib/api'
import { untrustedTapIn } from '../lib/tapTrust'
import { untrustedRefusal } from '../lib/trust'
import { consoleHeightSignal } from '../context/ConsoleHeightSignal'
import { trustSignal } from '../context/TrustSignal'
import { tapsSignal } from '../context/TapsSignal'
import AskMeadowButton from './AskMeadowButton'
import { failedJobDetail } from '../lib/jobExcerpt'
import { stepLabel } from '../lib/jobProgress'
import { CheckIcon, ChevronDownIcon, ChevronUpIcon, ClockIcon, SquareIcon, XIcon } from './Icons'
import ExternalLink from './ExternalLink'
import UntrustedTapNotice from './UntrustedTapNotice'
import FailExplainCard from './FailExplainCard'
import JobProgressStrip from './JobProgressStrip'
import CommandText from './CommandText'
import CopyDiagnosticsButton from './CopyDiagnosticsButton'

// Colour is never the only signal: each state has its own shape and a screen reader label.
function StatusIcon({ status }: { status: 'queued' | 'running' | 'success' | 'error' | 'cancelled' }) {
  const { t } = useTranslation()
  if (status === 'queued') {
    return (
      <span
        className="status-icon inline-flex shrink-0 text-base-content/60"
        role="img"
        aria-label={t('jobConsole.queuedStatus')}
      >
        <ClockIcon className="size-3.5" aria-hidden="true" />
      </span>
    )
  }
  if (status === 'running') {
    return (
      <span className="status-icon inline-flex shrink-0" role="img" aria-label={t('jobConsole.runningStatus')}>
        <span className="loading loading-spinner loading-xs text-primary" aria-hidden="true" />
      </span>
    )
  }
  if (status === 'success') {
    return (
      <span
        className="status-icon inline-flex shrink-0 text-success"
        role="img"
        aria-label={t('jobConsole.statusSuccess')}
      >
        <CheckIcon className="size-3.5" aria-hidden="true" />
      </span>
    )
  }
  if (status === 'cancelled') {
    return (
      <span
        className="status-icon inline-flex shrink-0 text-base-content/60"
        role="img"
        aria-label={t('jobConsole.statusCancelled')}
      >
        <SquareIcon className="size-3.5" aria-hidden="true" />
      </span>
    )
  }
  return (
    <span className="status-icon inline-flex shrink-0 text-error" role="img" aria-label={t('jobConsole.statusFailed')}>
      <XIcon className="size-3.5" aria-hidden="true" />
    </span>
  )
}

// Spelled out so the unused-string check still sees each key.
const waitingKey = {
  diskImage: 'jobConsole.waitDiskImage',
  diskImageStuck: 'jobConsole.waitDiskImageStuck',
  password: 'jobConsole.waitPassword',
} as const

const gistableTitleRe = /^(?:Install|Upgrade|Reinstall) (\S+)/

function GistLogsButton({ title }: { title: string }) {
  const { t } = useTranslation()
  const m = gistableTitleRe.exec(title)
  const state = useSignal<'idle' | 'loading' | { url: string } | { error: string }>('idle')

  if (!m) return null
  const name = m[1]

  async function create() {
    state.value = 'loading'
    try {
      const url = await api.gistLogs(name)
      state.value = { url }
    } catch (e) {
      state.value = { error: String(e) }
    }
  }

  if (state.value === 'idle') {
    return (
      <button type="button" className="btn btn-ghost btn-xs" onClick={create}>
        {t('jobConsole.createGist')}
      </button>
    )
  }
  if (state.value === 'loading') {
    return (
      <span className="btn btn-ghost btn-xs" aria-disabled>
        <span className="loading loading-spinner loading-xs" /> {t('jobConsole.uploading')}
      </span>
    )
  }
  if ('url' in state.value) {
    return (
      <ExternalLink className="link text-xs" href={state.value.url}>
        {state.value.url}
      </ExternalLink>
    )
  }
  return <span className="text-error text-xs">{state.value.error}</span>
}

export default function JobConsole() {
  const { t } = useTranslation()
  const {
    jobs,
    activeCount,
    queuedCount,
    consoleOpen,
    setConsoleOpen,
    setSelectedJobId,
    cancelJob,
    runJobNext,
    clearFinishedJobs,
    runAction,
  } = useJobs()
  const confirm = useConfirm()
  const bodyEl = useSignalRef<HTMLDivElement | null>(null)
  const rootEl = useSignalRef<HTMLDivElement | null>(null)

  // Publishes the console's drawn height so toasts can sit above it.
  useSignalEffect(() => {
    const el = rootEl.value
    if (!el) {
      consoleHeightSignal.value = 0
      return
    }
    const publish = () => (consoleHeightSignal.value = el.getBoundingClientRect().height)
    publish()
    const observer = new ResizeObserver(publish)
    observer.observe(el)
    return () => {
      observer.disconnect()
      consoleHeightSignal.value = 0
    }
  })

  const selectedSignal = useComputed(() => {
    const all = jobsSignal.value
    return all.find((j) => j.id === selectedJobIdSignal.value) ?? all[all.length - 1]
  })
  const selected = selectedSignal.value

  // The output of the selected job, when it failed.
  const failedOutput = useComputed(() => {
    const job = selectedSignal.value
    return job?.status === 'error' ? job.lines.map((l) => l.text).join('\n') : ''
  })
  // The one formula, cask or command Homebrew named in that refusal.
  const blockingRefusal = useComputed(() => untrustedRefusal(failedOutput.value))
  // The tap that stopped this job, until the user trusts it or the one item Homebrew named.
  const blockingTap = useComputed(() => {
    const name = untrustedTapIn(failedOutput.value)
    if (!name) return null
    const tapTrusted = tapsSignal.value.taps.some((tap) => tap.name === name && tap.trust !== 'untrusted')
    const refused = blockingRefusal.value
    const itemTrusted =
      !!refused &&
      !!trustSignal.value.list?.entries.some(
        (e) => e.kind === refused.kind && e.name.toLowerCase() === refused.name.toLowerCase()
      )
    return tapTrusted || itemTrusted ? null : name
  })

  // Retry goes through the same confirm and queue as any other change, then runs the same action again.
  async function retry() {
    const job = selectedSignal.value
    if (!job?.retry) return
    const { ok } = await confirm({
      title: t('failExplain.retryTitle', { title: job.title }),
      body: t('failExplain.retryBody'),
      confirmLabel: t('failExplain.retry'),
    })
    if (ok && job.retry) void runAction(job.retry)
  }

  // Only a pty-backed job (currently mas upgrade -- see App.SendJobInput)
  // can actually receive this. The draft is tagged with the job it was
  // typed for, so a half-typed password from a previous job never shows up
  // in the next one's input box.
  const draft = useSignal<{ jobId: string; text: string } | null>(null)
  const inputValue = useComputed(() =>
    draft.value && draft.value.jobId === selectedSignal.value?.id ? draft.value.text : ''
  )

  function sendInput() {
    if (!selected || !inputValue.value) return
    void api.sendJobInput(selected.id, inputValue.value)
    draft.value = null
  }

  // Keeps the output scrolled to the bottom as lines arrive or the
  // selected job changes. Runs after the render, so scrollHeight is current.
  useSignalEffect(() => {
    void selectedSignal.value?.lines.length
    void selectedSignal.value?.id
    const body = bodyEl.peek()
    if (body) body.scrollTop = body.scrollHeight
  })

  // A failed job that mead can explain gets a taller console, so the card doesn't squeeze the output out.
  const showCard =
    selected?.status === 'error' &&
    !!selected.explanation &&
    !(selected.explanation.kind === 'untrustedTap' && blockingTap.value)

  if (jobs.length === 0) {
    return null
  }

  return (
    <section
      ref={rootEl}
      aria-label={t('jobConsole.activity')}
      className="border-t border-primary/40 bg-base-200 flex flex-col shrink-0"
      style={{ height: consoleOpen ? (showCard ? '24rem' : '17.5rem') : '2.5rem' }}
    >
      <div className="flex items-center gap-2 px-3 h-10 shrink-0 text-sm">
        <button
          data-guide="job-console"
          type="button"
          className="flex items-center gap-2 flex-1 min-w-0 h-full hover:bg-base-200 transition-colors -mx-3 px-3"
          onClick={() => setConsoleOpen(!consoleOpen)}
          aria-expanded={consoleOpen}
        >
          <span className="font-medium">{t('jobConsole.activity')}</span>
          {activeCount > 0 && (
            <span className="badge badge-primary badge-sm">{t('jobConsole.running', { count: activeCount })}</span>
          )}
          {queuedCount > 0 && (
            <span className="badge badge-outline badge-sm">{t('jobConsole.waitingCount', { count: queuedCount })}</span>
          )}
          <span className="flex-1" />
          {!consoleOpen && selected?.status === 'running' && stepLabel(t, selected.progress) && (
            <span className="text-base-content/60 truncate max-w-48" data-testid="collapsed-step">
              {stepLabel(t, selected.progress)}
            </span>
          )}
          {selected && (
            <span className="text-base-content/60 truncate max-w-xs">
              <CommandText text={selected.title} />
            </span>
          )}
          <span className="text-base-content/50" aria-hidden="true">
            {consoleOpen ? <ChevronDownIcon className="size-4" /> : <ChevronUpIcon className="size-4" />}
          </span>
        </button>
        {activeCount === 0 && queuedCount === 0 && (
          <button
            type="button"
            className="btn btn-ghost btn-xs btn-circle shrink-0"
            title={t('jobConsole.closeTooltip')}
            aria-label={t('jobConsole.closeTooltip')}
            onClick={clearFinishedJobs}
          >
            <XIcon className="size-4" />
          </button>
        )}
      </div>

      {consoleOpen && (
        <div className="flex flex-1 min-h-0">
          <ul className="menu menu-sm w-56 shrink-0 border-r border-base-300 flex-nowrap overflow-y-auto flex-col">
            {[...jobs].reverse().map((j) => (
              <li key={j.id}>
                <button
                  type="button"
                  className={j.id === selected?.id ? 'menu-active' : ''}
                  onClick={() => setSelectedJobId(j.id)}
                >
                  <StatusIcon status={j.status} />
                  <span className="truncate">
                    <CommandText text={j.title} />
                  </span>
                </button>
              </li>
            ))}
          </ul>

          <div className="flex-1 flex flex-col min-w-0">
            {selected && (
              <div className="flex items-center gap-2 px-3 py-1.5 border-b border-base-300 text-xs text-base-content/60">
                <StatusIcon status={selected.status} />
                <span>
                  {selected.status === 'queued'
                    ? t('jobConsole.waitingFor', { title: selected.waitingFor ?? '' })
                    : selected.status === 'running'
                      ? t('jobConsole.runningStatus')
                      : selected.status === 'success'
                        ? t('jobConsole.finishedIn', {
                            // endedAt is always set alongside status:'success' by jobTracker's
                            // handleDone -- the fallback to startedAt (0 duration) only matters
                            // for TS's benefit, since endedAt is typed optional independently of
                            // status. Falls back to startedAt rather than Date.now() to keep this
                            // pure: an impure call here would make render output nondeterministic.
                            duration: duration(selected.startedAt, selected.endedAt ?? selected.startedAt),
                          })
                        : selected.status === 'cancelled'
                          ? t('jobConsole.statusCancelled')
                          : t('jobConsole.failedExitCode', { code: selected.exitCode ?? '?' })}
                </span>
                <span className="flex-1" />
                {selected.status === 'queued' && (
                  <span data-queue-position={selected.position}>
                    {selected.position === 1
                      ? t('jobConsole.queueNext')
                      : t('jobConsole.jobsAhead', { count: selected.position ?? 0 })}
                  </span>
                )}
                {selected.status === 'queued' && (selected.position ?? 0) > 1 && (
                  <button type="button" className="btn btn-ghost btn-xs" onClick={() => runJobNext(selected.id)}>
                    {t('jobConsole.runNext')}
                  </button>
                )}
                {(selected.status === 'running' || selected.status === 'queued') && (
                  <button type="button" className="btn btn-ghost btn-xs" onClick={() => cancelJob(selected.id)}>
                    {t('jobConsole.cancel')}
                  </button>
                )}
                {selected.status === 'error' && (
                  <AskMeadowButton
                    item={{
                      label: t('assistant.attachJob', { title: selected.title }),
                      detail: failedJobDetail(selected),
                    }}
                    question={t('assistant.askJob', { title: selected.title })}
                  />
                )}
                {selected.status === 'error' && (
                  <CopyDiagnosticsButton jobId={selected.id} className="btn btn-ghost btn-xs" />
                )}
                {selected.status === 'error' && <GistLogsButton title={selected.title} />}
              </div>
            )}
            {selected?.status === 'running' && selected.waiting && (
              <p
                role="status"
                data-waiting={selected.waiting}
                className="px-3 py-2 border-b border-base-300 bg-base-300/40 text-sm"
              >
                <span className="sr-only">{t('jobConsole.waitingLabel')}: </span>
                {t(waitingKey[selected.waiting])}
              </p>
            )}
            {selected?.status === 'running' && (
              <JobProgressStrip key={selected.id} progress={selected.progress} startedAt={selected.startedAt} />
            )}
            {showCard && selected?.explanation && (
              <div className="p-2 border-b border-base-300 max-h-[60%] overflow-y-auto shrink-0">
                <FailExplainCard
                  explanation={selected.explanation}
                  onRetry={selected.retry ? () => void retry() : undefined}
                />
              </div>
            )}
            {blockingTap.value && (
              <div className="p-2 border-b border-base-300">
                <UntrustedTapNotice taps={[blockingTap.value]} refusal={blockingRefusal.value} />
              </div>
            )}
            <div
              ref={bodyEl}
              role="log"
              aria-label={t('jobConsole.outputLabel')}
              tabIndex={0}
              className="console-pane flex-1 overflow-y-auto font-mono text-xs p-3"
            >
              {selected?.lines.length ? (
                selected.lines.map((l, i) => (
                  <div
                    key={i}
                    className={`whitespace-pre-wrap break-words ${l.stream === 'stderr' ? 'console-error font-semibold' : ''}`}
                    data-stream={l.stream}
                  >
                    {l.text}
                  </div>
                ))
              ) : (
                <div className="opacity-50">
                  {selected?.status === 'queued'
                    ? t('jobConsole.queuedOutput')
                    : selected?.status === 'cancelled'
                      ? ''
                      : t('jobConsole.waitingForOutput')}
                </div>
              )}
              {selected?.error && (
                <div className="console-warning mt-1 whitespace-pre-wrap break-words">{selected.error}</div>
              )}
            </div>
            {selected?.interactive && selected.status === 'running' && (
              <div className="border-t border-base-300 p-2">
                <input
                  type="password"
                  autoFocus
                  className="input input-sm w-full font-mono"
                  placeholder={t('jobConsole.inputPlaceholder')}
                  value={inputValue.value}
                  onInput={(e) => selected && (draft.value = { jobId: selected.id, text: e.currentTarget.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') sendInput()
                  }}
                />
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
