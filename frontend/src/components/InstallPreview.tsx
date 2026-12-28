import { untracked, useComputed, useSignal, useSignalEffect } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { api, type InstallCommand, type InstallPreview, type InstallPreviewItem } from '../lib/api'
import { answerInstall, loadInstallPreview, pendingInstall } from '../context/InstallPreviewSignal'
import { badgesFor, sizeOf, totalOf, type LaterVulns, type PreviewBadge } from '../lib/installPreview'
import { compiles, withSourceBuild } from '../lib/installOptions'
import { useModalDialog } from '../lib/useModalDialog'
import { HoldToolbar } from '../context/ToolbarSignal'
import DialogBackdrop from './DialogBackdrop'
import ErrorAlert from './ErrorAlert'
import InstallOptionsPanel, { useInstallOptions } from './InstallOptionsPanel'
import { AlertIcon, CheckIcon } from './Icons'

/** How long Install waits for the preview before it's allowed anyway. */
const SLOW_AFTER_MS = 4000

const toneClass: Record<PreviewBadge['tone'], string> = {
  warning: 'badge-warning badge-outline',
  error: 'badge-error badge-outline',
  info: 'badge-info badge-outline',
  success: 'badge-success badge-outline',
  neutral: 'badge-ghost',
}

export function Badge({ badge }: { badge: PreviewBadge }) {
  const { t } = useTranslation()
  return (
    <span
      className={`badge badge-sm gap-1 font-medium whitespace-nowrap ${toneClass[badge.tone]}`}
      title={badge.title || undefined}
    >
      {badge.tone === 'success' && <CheckIcon className="size-3" />}
      {badge.tone === 'warning' && <AlertIcon className="size-3" />}
      {t(`installPreview.${badge.label}`, badge.params ?? {})}
    </span>
  )
}

/** A size, or "Unknown" with what mead found out in the tooltip and for screen readers. */
export function Size({ bytes }: { bytes: InstallPreviewItem['download'] }) {
  const { t } = useTranslation()
  const size = sizeOf(bytes)
  if (size) return <span title={bytes.source || undefined}>{size}</span>
  return (
    <span className="text-base-content/60" title={bytes.reason || undefined}>
      {t('installPreview.unknown')}
      {bytes.reason && <span className="sr-only">: {bytes.reason}</span>}
    </span>
  )
}

function Row({ item, later }: { item: InstallPreviewItem; later: LaterVulns }) {
  const { t } = useTranslation()
  const badges = badgesFor(item, later)
  return (
    <tr>
      <td className="align-top">
        <div className="font-medium break-all">
          {item.name}
          {item.version && <span className="ml-2 font-mono text-xs text-base-content/60">{item.version}</span>}
        </div>
        {item.tap && !item.tap.startsWith('homebrew/') && (
          <div className="text-xs text-base-content/60 break-all">
            {t('installPreview.tapLabel', { tap: item.tap })}
          </div>
        )}
        {item.alreadyInstalled && (
          <div className="text-xs text-base-content/70">{t('installPreview.alreadyInstalled')}</div>
        )}
        {item.error && <div className="text-xs text-error break-words">{item.error}</div>}
        {badges.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-1">
            {badges.map((b) => (
              <Badge key={b.id} badge={b} />
            ))}
          </div>
        )}
      </td>
      <td className="align-top text-right font-mono text-xs tabular-nums whitespace-nowrap">
        {!item.alreadyInstalled && <Size bytes={item.download} />}
      </td>
      <td className="align-top text-right font-mono text-xs tabular-nums whitespace-nowrap">
        {!item.alreadyInstalled && <Size bytes={item.disk} />}
      </td>
    </tr>
  )
}

function Total({ label, total }: { label: string; total: InstallPreview['download'] }) {
  const { t } = useTranslation()
  const shown = totalOf(total)
  return (
    <div className="flex-1 rounded-box bg-base-200 border border-base-300 px-4 py-2">
      <div className="text-xs text-base-content/60">{label}</div>
      <div className="text-xl font-semibold tabular-nums">
        {shown ? (
          shown.partial ? (
            t('installPreview.atLeast', { size: shown.size })
          ) : (
            shown.size
          )
        ) : (
          <span className="text-base-content/60">{t('installPreview.unknown')}</span>
        )}
      </div>
    </div>
  )
}

/** The preview's content, once it's worked out. */
export function InstallPreviewBody({
  preview,
  name,
  later = {},
}: {
  preview: InstallPreview
  name: string
  later?: LaterVulns
}) {
  const { t } = useTranslation()
  const asked = preview.items.filter((i) => i.requested)
  const along = preview.items.filter((i) => !i.requested)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-3">
        <Total label={t('installPreview.download')} total={preview.download} />
        <Total label={t('installPreview.onDisk')} total={preview.onDisk} />
      </div>
      <table className="table table-sm table-fixed">
        <colgroup>
          <col />
          <col className="w-28" />
          <col className="w-28" />
        </colgroup>
        <thead>
          <tr>
            <th>{t('installPreview.columnPackage')}</th>
            <th className="text-right">{t('installPreview.download')}</th>
            <th className="text-right">{t('installPreview.onDisk')}</th>
          </tr>
        </thead>
        <tbody>
          {asked.map((item) => (
            <Row key={`${item.isCask}:${item.name}`} item={item} later={later} />
          ))}
          {along.length > 0 && (
            <tr>
              <th colSpan={3} className="text-xs font-semibold text-base-content/70 bg-base-200">
                {t('installPreview.dependencies', { count: along.length })}
              </th>
            </tr>
          )}
          {along.map((item) => (
            <Row key={`${item.isCask}:${item.name}`} item={item} later={later} />
          ))}
        </tbody>
      </table>
      {along.length === 0 && !preview.planReason && !asked.every((i) => i.alreadyInstalled) && (
        <p className="text-xs text-base-content/60">{t('installPreview.noDependencies')}</p>
      )}
      {preview.planReason && (
        <p role="note" className="text-xs text-base-content/70 break-words">
          {t('installPreview.planReason', { name, reason: preview.planReason })}
        </p>
      )}
      {preview.lookupsOff && (
        <p role="note" className="text-xs text-base-content/70">
          {t('installPreview.lookupsOff')}
        </p>
      )}
    </div>
  )
}

/** What shows while the preview is being worked out. */
export function InstallPreviewSkeleton() {
  const { t } = useTranslation()
  return (
    <div role="status" className="flex flex-col gap-3">
      <span className="sr-only">{t('installPreview.loading')}</span>
      <div aria-hidden="true" className="flex flex-col gap-3">
        <div className="flex gap-3">
          <div className="skeleton h-16 flex-1" />
          <div className="skeleton h-16 flex-1" />
        </div>
        <div className="skeleton h-4 w-2/3" />
        <div className="skeleton h-4 w-1/2" />
        <div className="skeleton h-4 w-3/5" />
      </div>
    </div>
  )
}

interface DialogProps {
  name: string
  isCask: boolean
  /** Reinstall has no preview: nothing new comes along. Install is the default. */
  command?: InstallCommand
  onCancel: () => void
  /** Called with the brew options chosen, which can be none. */
  onInstall: (options: string[]) => void
}

/**
 * Shows what installing a package would do before it does it: what comes
 * along, the download and on-disk sizes, and anything worth knowing about where
 * it's from. Under it, the brew options that can be added and the exact
 * command that will run. Mounted only while it's open. Install is allowed as
 * soon as the preview is in, or fails, or has taken a few seconds.
 *
 * With command "reinstall" it asks the same about reinstalling, without a
 * preview.
 */
export function InstallPreviewDialog({ name, isCask, command = 'install', onCancel, onInstall }: DialogProps) {
  const { t } = useTranslation()
  const reinstall = command === 'reinstall'
  const preview = useSignal<InstallPreview | null>(null)
  const error = useSignal<string | null>(null)
  const later = useSignal<LaterVulns>({})
  const slow = useSignal(false)
  const context = useComputed(() => {
    const asked = preview.value?.items.find((i) => i.requested)
    return { hasHead: Boolean(asked?.hasHead), trust: asked?.trust.state ?? 'unknown' }
  })
  const options = useInstallOptions(command, name, isCask, context)
  const ready = useComputed(
    () => options.loaded.value && (reinstall || preview.value !== null || error.value !== null || slow.value)
  )
  const shownPreview = useComputed(() => (preview.value ? withSourceBuild(preview.value, options.chosen.value) : null))

  useSignalEffect(() => {
    if (reinstall) return
    let open = true
    untracked(() => {
      loadInstallPreview(name, isCask)
        .then((p) => {
          if (!open) return
          preview.value = p
          const pending = p.items.filter((i) => i.vulns.state === 'pending').map((i) => i.fullName || i.name)
          if (pending.length === 0) return
          api
            .previewInstallVulns(pending)
            .then((found) => open && (later.value = found))
            .catch((e) => {
              if (!open) return
              later.value = Object.fromEntries(
                pending.map((n) => [n, { state: 'unknown', open: 0, patched: 0, reason: String(e) }])
              )
            })
        })
        .catch((e) => open && (error.value = String(e)))
    })
    const timer = setTimeout(() => (slow.value = true), SLOW_AFTER_MS)
    return () => {
      open = false
      clearTimeout(timer)
      if (!preview.peek() && !error.peek()) void api.cancelInstallPreview()
    }
  })

  const { ref: dialogRef, onCancel: onEscape } = useModalDialog(onCancel)
  const p = shownPreview.value
  const chosen = options.chosen.value
  const title = reinstall ? t('installOptions.reinstallTitle', { name }) : t('installPreview.title', { name })
  return (
    <dialog className="modal" ref={dialogRef} onCancel={onEscape} aria-labelledby="install-preview-title">
      <HoldToolbar />
      <div className="modal-box max-w-2xl flex flex-col">
        <h3 id="install-preview-title" className="font-bold text-lg break-all">
          {title}
        </h3>
        <div className="py-3 overflow-y-auto flex flex-col gap-3" aria-busy={!ready.value}>
          {reinstall ? (
            <p className="text-sm">{t('installOptions.reinstallBody', { name })}</p>
          ) : error.value ? (
            <ErrorAlert
              title={t('installPreview.error')}
              message={`${error.value}\n${t('installPreview.errorHint')}`}
              bee={false}
            />
          ) : p ? (
            <InstallPreviewBody preview={p} name={name} later={later.value} />
          ) : (
            <InstallPreviewSkeleton />
          )}
          {!reinstall && !p && !error.value && slow.value && (
            <p className="text-xs text-base-content/70">{t('installPreview.slow')}</p>
          )}
          {!reinstall && p && compiles(chosen) && (
            <p role="note" className="text-xs text-base-content/70">
              {t('installOptions.noBottleSize', { name })}
            </p>
          )}
          <InstallOptionsPanel state={options} command={command} context={context} />
        </div>
        <div className="modal-action items-center mt-2">
          <button type="button" className="btn" onClick={onCancel}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!ready.value || options.blocked.value || Boolean(options.commandError.value)}
            onClick={() => onInstall(chosen)}
          >
            {reinstall ? t('common.reinstall') : t('common.install')}
          </button>
        </div>
      </div>
      <DialogBackdrop onClose={onCancel} />
    </dialog>
  )
}

/** Draws the install preview for whatever confirmInstall is waiting on. Rendered once in App. */
export function InstallPreviewHost() {
  const open = pendingInstall.value
  if (!open) return null
  return (
    <InstallPreviewDialog
      key={`${open.command}:${open.isCask}:${open.name}`}
      name={open.name}
      isCask={open.isCask}
      command={open.command}
      onCancel={() => answerInstall(null)}
      onInstall={(options) => answerInstall({ options })}
    />
  )
}

/** One line of sizes for a package that isn't installed, such as in its details. */
export function InstallSizeLine({ name, isCask }: { name: string; isCask: boolean }) {
  const { t } = useTranslation()
  const preview = useSignal<InstallPreview | null>(null)
  const failed = useSignal(false)

  useSignalEffect(() => {
    let open = true
    untracked(() => {
      loadInstallPreview(name, isCask)
        .then((p) => open && (preview.value = p))
        .catch(() => open && (failed.value = true))
    })
    return () => {
      open = false
    }
  })

  if (failed.value) return null
  const p = preview.value
  if (!p) {
    return (
      <div role="status" className="mt-2">
        <span className="sr-only">{t('installPreview.sizeLineLoading')}</span>
        <div aria-hidden="true" className="skeleton h-4 w-64 max-w-full" />
      </div>
    )
  }
  const requested = p.items.find((i) => i.requested)
  if (requested?.alreadyInstalled) return null
  const download = totalOf(p.download)
  const disk = totalOf(p.onDisk)
  const show = (x: ReturnType<typeof totalOf>) =>
    x ? (x.partial ? t('installPreview.atLeast', { size: x.size }) : x.size) : t('installPreview.unknown')
  const along = p.items.filter((i) => !i.requested).length
  return (
    <p className="text-xs text-base-content/70 mt-2 tabular-nums">
      {t('installPreview.sizeLine', { download: show(download), disk: show(disk) })}
      {along > 0 && <> · {t('installPreview.sizeLineDependencies', { count: along })}</>}
    </p>
  )
}
