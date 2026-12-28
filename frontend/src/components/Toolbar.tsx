import { untracked, useSignal, useSignalEffect, type ReadonlySignal } from '@preact/signals'
import { useSignalRef } from '@preact/signals/utils'
import { Events } from '@wailsio/runtime'
import { useTranslation } from 'react-i18next'
import { capabilitiesSignal, useCapabilities } from '../context/CapabilitiesSignal'
import { systemInfoSignal } from '../context/SystemInfoSignal'
import { dialogOpenSignal } from '../context/ToolbarSignal'
import { languageSignal } from '../i18n'
import { api } from '../lib/api'
import { formatHomebrewLastUpdated } from '../lib/formatHomebrewLastUpdated'
import { primaryShortcutModifierLabel } from '../lib/navCapabilities'
import ChatButton from './ChatButton'
import { RefreshIcon } from './Icons'

interface Props {
  /** Translation key of the current page's title. */
  titleKey: ReadonlySignal<string>
  updating: ReadonlySignal<boolean>
  onUpdate: () => void
}

/**
 * The strip along the top with the page's title and Update Homebrew. On macOS
 * that's the window's own toolbar (see internal/toolbar): this sends it what to
 * show and leaves room for it. Everywhere else it's drawn here.
 */
export default function Toolbar(props: Props) {
  const { hasNativeToolbar } = useCapabilities()
  return hasNativeToolbar ? <NativeToolbar {...props} /> : <PageToolbar {...props} />
}

function NativeToolbar({ titleKey, updating, onUpdate }: Props) {
  const { t } = useTranslation()
  const contentEl = useSignalRef<HTMLDivElement | null>(null)
  const titleLeft = useSignal(0)

  useSignalEffect(() => Events.On('toolbar:update', onUpdate))

  // The toolbar is above the page, so dialogs have to start below it.
  useSignalEffect(() => {
    document.documentElement.dataset.nativeToolbar = ''
    return () => {
      delete document.documentElement.dataset.nativeToolbar
    }
  })

  // The sidebar's width follows the text size, and the title lines up with the
  // page beside it.
  useSignalEffect(() => {
    const el = contentEl.value
    if (!el) return
    const observer = new ResizeObserver(() => {
      titleLeft.value = el.getBoundingClientRect().left
    })
    observer.observe(el)
    return () => observer.disconnect()
  })

  useSignalEffect(() => {
    void languageSignal.value
    // Until the capabilities arrive, having a toolbar is only a guess.
    if (!capabilitiesSignal.value.caps || titleLeft.value === 0) return
    const info = systemInfoSignal.value.info
    const state = {
      title: t(titleKey.value),
      subtitle: info
        ? `${info.brewVersion} · ${t('common.lastUpdatedLabel')} ${formatHomebrewLastUpdated(t, info.homebrewLastUpdated)}`
        : '',
      searchLabel: t('app.viewTitles.search'),
      searchHint: `${t('commandPalette.placeholder')} (⌘K)`,
      updateLabel: t('common.updateHomebrew'),
      updating: updating.value,
      enabled: !dialogOpenSignal.value,
      titleLeft: titleLeft.value,
    }
    untracked(() => {
      api.setToolbar(state).catch((e) => {
        console.error('Failed to update the toolbar:', e)
      })
    })
  })

  return (
    // In pixels because macOS doesn't scale the toolbar with mead's text size.
    <div className="drag-region h-[52px] shrink-0 px-6 border-b border-base-300 bg-floor">
      <div ref={contentEl} />
    </div>
  )
}

function PageToolbar({ titleKey, updating, onUpdate }: Props) {
  const { t } = useTranslation()
  const capabilities = useCapabilities()
  const systemInfo = systemInfoSignal.value.info
  return (
    <header className="@container drag-region h-14 shrink-0 flex items-center px-6 border-b border-base-300 bg-floor">
      <span className="min-w-0 truncate text-sm font-semibold text-base-content/60">{t(titleKey.value)}</span>
      <div className="ml-auto pl-4 shrink-0 flex items-center gap-4">
        {systemInfo && (
          <div className="text-xs text-base-content/50 text-right no-drag hidden @3xl:block whitespace-nowrap leading-tight">
            <div className="font-mono">{systemInfo.brewVersion}</div>
            <div>
              {t('common.lastUpdatedLabel')} {formatHomebrewLastUpdated(t, systemInfo.homebrewLastUpdated)}
            </div>
          </div>
        )}
        <button
          data-guide="toolbar-update"
          type="button"
          className="btn btn-sm btn-outline no-drag whitespace-nowrap"
          disabled={updating.value}
          onClick={onUpdate}
        >
          {updating.value ? (
            <span className="loading loading-spinner loading-xs" />
          ) : (
            <RefreshIcon className="size-4" />
          )}
          {t('common.updateHomebrew')}
        </button>
        <ChatButton />
        {/* The hint goes first when the bar is short, so the page title keeps its room. */}
        <span className="hidden @2xl:flex items-center gap-1 text-base-content/70" aria-hidden="true">
          <kbd className="kbd kbd-sm keycap">{primaryShortcutModifierLabel(capabilities)}</kbd>
          <kbd className="kbd kbd-sm keycap">K</kbd>
        </span>
      </div>
    </header>
  )
}
