import { useSignal } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { useJobs } from '../context/JobsContext'
import {
  canTick,
  chooseProjectFolder,
  closeProjectSetup,
  installProject,
  projectSetupSignal,
  scanProjectFolder,
  selectedFormulae,
  setWriteBrewfile,
  toggleTool,
  type ProjectSetup,
} from '../context/ProjectSetupSignal'
import type { InstallPreview, ProjectItem } from '../lib/api'
import { badgesFor, totalOf } from '../lib/installPreview'
import { previewItemFor, shortList, skipReasonKey, sourceFiles } from '../lib/projectSetup'
import { ASSISTANT_NAME } from '../lib/assistantName'
import CopyCommand from './CopyCommand'
import ErrorAlert from './ErrorAlert'
import { Badge, Size } from './InstallPreview'
import { AlertIcon, BrewfileIcon, CheckIcon, XIcon } from './Icons'

const statusTone: Record<string, string> = {
  install: 'badge-primary badge-outline',
  mismatch: 'badge-warning badge-outline',
  installed: 'badge-success badge-outline',
  managed: 'badge-info badge-outline',
  elsewhere: 'badge-ghost',
  unavailable: 'badge-ghost',
}

/** The status in words, so colour is never the only signal. */
function StatusBadge({ status }: { status: string }) {
  const { t } = useTranslation()
  return (
    <span className={`badge badge-sm gap-1 whitespace-nowrap ${statusTone[status] ?? 'badge-ghost'}`}>
      {status === 'installed' && <CheckIcon className="size-3" />}
      {status === 'mismatch' && <AlertIcon className="size-3" />}
      {t(`projectSetup.status.${status}`)}
    </span>
  )
}

function ChooseCard({ s }: { s: ProjectSetup }) {
  const { t } = useTranslation()
  const typed = useSignal('')
  return (
    <div className="space-y-3">
      <p className="text-sm text-base-content/80">{t('projectSetup.chooseBody', { name: ASSISTANT_NAME })}</p>
      <button type="button" className="btn btn-sm btn-primary" onClick={() => void chooseProjectFolder()}>
        <BrewfileIcon className="size-4" /> {t('projectSetup.choose')}
      </button>
      <form
        className="space-y-1"
        onSubmit={(e) => {
          e.preventDefault()
          void scanProjectFolder(typed.value)
        }}
      >
        <label className="block text-xs text-base-content/70" htmlFor="project-path">
          {t('projectSetup.pathLabel')}
        </label>
        <div className="flex gap-2">
          <input
            id="project-path"
            className="input input-sm flex-1 min-w-0 font-mono text-xs"
            placeholder={t('projectSetup.pathPlaceholder')}
            value={typed.value}
            onInput={(e) => (typed.value = e.currentTarget.value)}
            autoComplete="off"
            spellcheck={false}
          />
          <button type="submit" className="btn btn-sm" disabled={typed.value.trim() === ''}>
            {t('projectSetup.scan')}
          </button>
        </div>
      </form>
      <p className="text-xs text-base-content/60">{t('projectSetup.dropHint')}</p>
      {s.error && <ErrorAlert title={t('projectSetup.errorTitle')} message={s.error} bee={false} className="text-sm" />}
    </div>
  )
}

function Notes({ item }: { item: ProjectItem }) {
  const { t } = useTranslation()
  const alt = item.alternative
  return (
    <div className="mt-1 space-y-1 text-xs text-base-content/70">
      {item.status === 'installed' && (
        <p>{t('projectSetup.noteInstalled', { formula: item.installedFormula, version: item.installedVersion })}</p>
      )}
      {item.status === 'mismatch' && item.formula !== '' && (
        <p>
          {t('projectSetup.noteMismatch', {
            formula: item.installedFormula,
            version: item.installedVersion,
            target: item.formula,
          })}
        </p>
      )}
      {item.status === 'mismatch' && item.formula === '' && (
        <p>{t('projectSetup.noteOlder', { formula: item.installedFormula, version: item.installedVersion })}</p>
      )}
      {item.status === 'managed' && (
        <>
          <p>
            {item.shadowed
              ? t('projectSetup.noteShadowed', { tool: item.tool, source: item.shadowed })
              : t('projectSetup.noteManaged', { manager: alt?.manager ?? '' })}
          </p>
          {alt && <CopyCommand label={t('projectSetup.runInFolder', { manager: alt.manager })} text={alt.command} />}
        </>
      )}
      {item.status === 'elsewhere' && <p>{t('projectSetup.noteElsewhere', { path: item.path })}</p>}
      {item.status === 'unavailable' && (
        <>
          <p>{t('projectSetup.noteUnavailable')}</p>
          {alt && <CopyCommand label={t('projectSetup.runInFolder', { manager: alt.manager })} text={alt.command} />}
        </>
      )}
      {item.conflict && (
        <p className="text-warning-content">
          <AlertIcon className="mr-1 inline size-3" />
          {t('projectSetup.noteConflict')}
        </p>
      )}
      {item.fromReadme && item.status === 'install' && <p>{t('projectSetup.noteReadme')}</p>}
      {item.versioned && item.status !== 'installed' && item.formula !== '' && <p>{t('projectSetup.noteVersioned')}</p>}
    </div>
  )
}

function ToolRow({ item, s }: { item: ProjectItem; s: ProjectSetup }) {
  const { t } = useTranslation()
  const tickable = canTick(item)
  const id = `project-tool-${item.tool}`
  const pv = previewItemFor(s.preview, item.formula)
  const ticked = s.selected.includes(item.tool)
  const files = sourceFiles(item).join(', ')
  return (
    <li className="rounded-field border border-base-300 bg-base-100 px-3 py-2" data-testid="project-tool">
      <div className="flex items-start gap-2">
        {tickable ? (
          <input
            id={id}
            type="checkbox"
            className="checkbox checkbox-sm checkbox-primary mt-0.5"
            checked={ticked}
            disabled={s.install === 'running'}
            onChange={() => toggleTool(item.tool)}
          />
        ) : (
          <span className="size-5 shrink-0" aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {tickable ? (
              <label htmlFor={id} className="cursor-pointer font-medium break-all">
                {item.tool}
              </label>
            ) : (
              <span className="font-medium break-all">{item.tool}</span>
            )}
            <span className="font-mono text-xs text-base-content/70">
              {item.wanted ? t('projectSetup.wants', { version: item.wanted }) : t('projectSetup.wantsAny')}
            </span>
            <StatusBadge status={item.status} />
          </div>
          <p className="text-xs text-base-content/60 break-all">{t('projectSetup.from', { files })}</p>
          <Notes item={item} />
          {tickable && ticked && item.formula !== '' && (
            <div className="mt-1 text-xs">
              <span className="font-mono">{item.formula}</span>
              {pv ? (
                <span className="ml-2 tabular-nums text-base-content/70">
                  <Size bytes={pv.download} /> · <Size bytes={pv.disk} /> {t('projectSetup.onDiskShort')}
                </span>
              ) : s.previewLoading ? (
                <span className="ml-2 text-base-content/60">{t('projectSetup.sizesLoading')}</span>
              ) : null}
              {pv && badgesFor(pv, s.vulns).length > 0 && (
                <div className="mt-1 flex flex-wrap gap-1">
                  {badgesFor(pv, s.vulns).map((b) => (
                    <Badge key={b.id} badge={b} />
                  ))}
                </div>
              )}
              {pv?.error && <p className="text-error break-words">{pv.error}</p>}
            </div>
          )}
        </div>
      </div>
    </li>
  )
}

function Totals({ preview }: { preview: InstallPreview }) {
  const { t } = useTranslation()
  const show = (total: InstallPreview['download']) => {
    const x = totalOf(total)
    return x ? (x.partial ? t('installPreview.atLeast', { size: x.size }) : x.size) : t('installPreview.unknown')
  }
  const along = preview.items.filter((i) => !i.requested && !i.alreadyInstalled).length
  return (
    <div className="rounded-field bg-base-200 px-3 py-2 text-sm" data-testid="project-totals">
      <div className="flex gap-4 tabular-nums">
        <span>
          <span className="text-xs text-base-content/60">{t('installPreview.download')} </span>
          <strong>{show(preview.download)}</strong>
        </span>
        <span>
          <span className="text-xs text-base-content/60">{t('installPreview.onDisk')} </span>
          <strong>{show(preview.onDisk)}</strong>
        </span>
      </div>
      {along > 0 && (
        <p className="text-xs text-base-content/70">{t('installPreview.dependencies', { count: along })}</p>
      )}
    </div>
  )
}

function ReadFiles({ s }: { s: ProjectSetup }) {
  const { t } = useTranslation()
  const plan = s.plan!
  return (
    <details className="text-xs text-base-content/70" data-testid="project-read">
      <summary className="cursor-pointer w-fit">
        {t('projectSetup.readSummary', { count: plan.files.length, left: plan.skipped.length })}
      </summary>
      <div className="mt-1 space-y-2 pl-3 border-l-2 border-base-300">
        {plan.files.length > 0 && (
          <ul className="font-mono break-all">
            {plan.files.map((f) => (
              <li key={f.path}>{f.path}</li>
            ))}
          </ul>
        )}
        {plan.skipped.length > 0 && (
          <div>
            <p className="font-semibold">{t('projectSetup.leftAlone')}</p>
            <ul className="break-all">
              {plan.skipped.map((f) => (
                <li key={f.path}>
                  <span className="font-mono">{f.path}</span>: {t(`projectSetup.skip.${skipReasonKey(f.reason)}`)}
                </li>
              ))}
            </ul>
          </div>
        )}
        <p>{t('projectSetup.neverReads')}</p>
      </div>
    </details>
  )
}

function PlanNotes({ plan }: { plan: NonNullable<ProjectSetup['plan']> }) {
  const { t } = useTranslation()
  const casks = shortList(plan.casks)
  const foreign = shortList(plan.foreign)
  return (
    <div className="space-y-1 text-xs text-base-content/70">
      {plan.hasDocker && <p>{t('projectSetup.noteDocker')}</p>}
      {plan.casks.length > 0 && (
        <p>{t('projectSetup.noteCasks', { names: casks.shown.join(', ') + (casks.more ? ` +${casks.more}` : '') })}</p>
      )}
      {plan.foreign.length > 0 && (
        <p>
          {t('projectSetup.noteForeign', {
            names: foreign.shown.join(', ') + (foreign.more ? ` +${foreign.more}` : ''),
          })}
        </p>
      )}
      {plan.truncated && <p>{t('projectSetup.noteTruncated')}</p>}
      {plan.managers.length > 0 && <p>{t('projectSetup.noteManagers', { names: plan.managers.join(', ') })}</p>}
    </div>
  )
}

function ReadyCard({ s }: { s: ProjectSetup }) {
  const { t } = useTranslation()
  const { runAction } = useJobs()
  const plan = s.plan!
  const names = selectedFormulae(s)
  const running = s.install === 'running'
  return (
    <div className="space-y-3">
      <ReadFiles s={s} />
      {plan.items.length === 0 ? (
        <p className="text-sm text-base-content/70" data-testid="project-empty">
          {t('projectSetup.empty')}
        </p>
      ) : (
        <ul className="space-y-2" aria-label={t('projectSetup.toolsLabel')}>
          {plan.items.map((item) => (
            <ToolRow key={item.tool} item={item} s={s} />
          ))}
        </ul>
      )}
      <PlanNotes plan={plan} />
      {s.preview && names.length > 0 && <Totals preview={s.preview} />}
      {s.previewError && names.length > 0 && (
        <p role="note" className="text-xs text-base-content/70 break-words">
          {t('projectSetup.sizesError', { error: s.previewError })}
        </p>
      )}
      {s.install === 'done' && (
        <p role="status" className="text-sm text-success">
          {t('projectSetup.installDone')}
        </p>
      )}
      {s.install === 'failed' && (
        <p role="alert" className="text-sm text-error">
          {t('projectSetup.installFailed')}
        </p>
      )}
      {plan.items.some(canTick) && (
        <div className="space-y-2 border-t border-base-300 pt-3">
          <label className={`flex items-start gap-2 text-xs ${plan.hasBrewfile ? 'opacity-60' : 'cursor-pointer'}`}>
            <input
              type="checkbox"
              className="checkbox checkbox-xs mt-0.5"
              checked={s.writeBrewfile && !plan.hasBrewfile}
              disabled={plan.hasBrewfile || running}
              onChange={(e) => setWriteBrewfile(e.currentTarget.checked)}
            />
            <span>{plan.hasBrewfile ? t('projectSetup.brewfileExists') : t('projectSetup.brewfile')}</span>
          </label>
          <button
            type="button"
            data-guide="project-install"
            className="btn btn-sm btn-primary w-full"
            disabled={names.length === 0 || running}
            onClick={() => void installProject(runAction)}
          >
            {running ? (
              <>
                <span className="loading loading-spinner loading-xs" aria-hidden="true" />{' '}
                {t('projectSetup.installing')}
              </>
            ) : (
              t('projectSetup.install', { count: names.length })
            )}
          </button>
          <p className="text-xs text-base-content/60">{t('projectSetup.approve')}</p>
        </div>
      )}
    </div>
  )
}

/**
 * The card for setting up a project folder, in the Meadow panel. It shows what the folder's own files say it
 * needs, what this Mac has of it and what is left, and installs what is ticked in one job. The scan is local,
 * so none of it needs Meadow to be connected. State is in context/ProjectSetupSignal.ts.
 */
export default function ProjectSetupCard() {
  const { t } = useTranslation()
  const s = projectSetupSignal.value
  if (!s) return null
  const name = s.plan?.name ?? ''
  return (
    <section
      aria-labelledby="project-card-title"
      className="rounded-box border border-base-300 bg-base-200 p-3 shadow-card space-y-3"
      data-testid="project-card"
    >
      <header className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 id="project-card-title" className="text-sm font-semibold break-all">
            {s.state === 'ready' ? t('projectSetup.title', { name }) : t('projectSetup.chooseTitle')}
          </h3>
          {s.path && <p className="text-xs font-mono text-base-content/60 break-all">{s.path}</p>}
        </div>
        {s.state !== 'choose' && (
          <button type="button" className="btn btn-ghost btn-xs" onClick={() => void chooseProjectFolder()}>
            {t('projectSetup.another')}
          </button>
        )}
        <button
          type="button"
          className="btn btn-ghost btn-xs btn-square"
          aria-label={t('projectSetup.close')}
          onClick={closeProjectSetup}
        >
          <XIcon className="size-4" />
        </button>
      </header>
      {s.state === 'choose' && <ChooseCard s={s} />}
      {s.state === 'scanning' && (
        <div role="status" className="space-y-2" data-testid="project-scanning">
          <span className="sr-only">{t('projectSetup.scanning', { path: s.path })}</span>
          <div aria-hidden="true" className="space-y-2">
            <div className="skeleton h-4 w-2/3" />
            <div className="skeleton h-12 w-full" />
            <div className="skeleton h-12 w-full" />
          </div>
        </div>
      )}
      {s.state === 'error' && (
        <ErrorAlert
          title={t('projectSetup.errorTitle')}
          message={s.error}
          onRetry={() => void scanProjectFolder(s.path)}
          bee={false}
          className="text-sm"
        />
      )}
      {s.state === 'ready' && <ReadyCard s={s} />}
    </section>
  )
}
