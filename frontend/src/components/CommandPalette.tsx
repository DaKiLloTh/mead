import { useComputed, useSignal, useSignalEffect } from '@preact/signals'
import DialogBackdrop from './DialogBackdrop'
import { useSignalRef } from '@preact/signals/utils'
import type { VNode, TargetedKeyboardEvent } from 'preact'
import { Events } from '@wailsio/runtime'
import { useTranslation } from 'react-i18next'
import { filterNavItems, filterPackages } from '../lib/paletteFilter'
import { isPrimaryShortcutModifierPressed, visibleNavItems } from '../lib/navCapabilities'
import { installedPackagesSignal } from '../context/InstalledPackagesSignal'
import { capabilitiesSignal } from '../context/CapabilitiesSignal'
import { resolveCapabilities } from '../context/capabilitiesCache'
import { bump } from '../context/RefreshSignal'
import { languageSignal } from '../i18n'
import { navItems, type ViewKey } from './Sidebar'
import PackageDetailModal, { type DetailTarget } from './PackageDetailModal'
import TypeBadge from './TypeBadge'
import { BrewfileIcon, ChatIcon, DownloadIcon, PackageIcon, SearchIcon } from './Icons'
import { openMoveTab } from '../context/MoveSignal'
import { chooseProjectFolder } from '../context/ProjectSetupSignal'
import { chatEnabledSignal, openPanel } from '../context/AssistantChatSignal'
import { ASSISTANT_NAME } from '../lib/assistantName'
import { HoldToolbar } from '../context/ToolbarSignal'
import { useModalDialog } from '../lib/useModalDialog'

interface Props {
  onNavigate: (view: ViewKey) => void
  /**
   * Initial value of the internal `open` state. App.tsx never passes this
   * (real usage is always Cmd+K-driven), so it exists purely so a Storybook
   * story can render the palette open without simulating a real keydown --
   * a simulated Cmd+K bubbles to `window`, which Storybook's own manager UI
   * also listens on globally for its own search shortcut, causing the
   * sidebar to reset/filter every time that story mounted.
   */
  defaultOpen?: boolean
}

/** Words, besides the label, that find the Move to a new Mac command. Not translated: they are what people type. */
const MOVE_KEYWORDS = ['move', 'migrate', 'migration', 'new mac', 'transfer', 'bundle', 'export', 'import']
/** Words, besides the label, that find the Set up a project command. */
const PROJECT_KEYWORDS = ['project', 'folder', 'repo', 'setup', 'set up', 'dependencies', 'brewfile']

type ResultRow =
  | {
      kind: 'nav'
      rowKey: string
      label: string
      icon: (p: { className?: string }) => VNode
      view: ViewKey
    }
  | { kind: 'assistant'; rowKey: string; label: string }
  | { kind: 'move'; rowKey: string; label: string }
  | { kind: 'project'; rowKey: string; label: string }
  | { kind: 'package'; rowKey: string; label: string; name: string; isCask: boolean }

/**
 * Global Cmd+K command palette. Mounted once near the top of the app
 * (sibling to JobConsole/Toasts) so it's summonable from any view. Owns its
 * own open/query/detail state — it doesn't need to live in a shared context
 * since nothing else in the app needs to read or drive it.
 */
export default function CommandPalette({ onNavigate, defaultOpen = false }: Props) {
  const { t } = useTranslation()
  const open = useSignal(defaultOpen)
  const query = useSignal('')
  const activeIndex = useSignal(0)
  // Backed by the shared installed-packages cache (populated at app start
  // and kept fresh in the background), so the palette's package search is
  // warm on first open instead of fetching lazily every session.
  const packagesLoading = installedPackagesSignal.value.loading
  const detail = useSignal<DetailTarget | null>(null)
  const inputEl = useSignalRef<HTMLInputElement | null>(null)
  const listEl = useSignalRef<HTMLUListElement | null>(null)
  // showModal() traps Tab inside the palette and makes the page behind it inert.
  const { ref: dialogRef, onCancel } = useModalDialog(() => setOpen(false), open)

  // Opening resets the transient state; the input is focused by the effect
  // below once the dialog is actually visible.
  function setOpen(next: boolean) {
    if (next && !open.peek()) {
      query.value = ''
      activeIndex.value = 0
    }
    open.value = next
  }

  // Global Cmd+K (or Ctrl+K where the platform has no Cmd key, see
  // Capabilities.hasCmdModifierKey) toggles the palette from anywhere;
  // Escape closes it. Reads open and capabilities at keypress time, so the
  // listener is attached once for the life of the component.
  useSignalEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const capabilities = resolveCapabilities(capabilitiesSignal.peek())
      if (isPrimaryShortcutModifierPressed(e, capabilities) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen(!open.peek())
        return
      }
      if (e.key === 'Escape' && open.peek()) {
        e.preventDefault()
        setOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  })

  // The search button in the window's toolbar, and the Mac menu bar's command.
  useSignalEffect(() => Events.On('toolbar:search', () => setOpen(true)))
  useSignalEffect(() =>
    Events.On('menu:command', (event) => {
      if (event.data === 'find') setOpen(true)
    })
  )

  useSignalEffect(() => {
    if (open.value) inputEl.peek()?.focus()
  })

  // Translated nav labels. Reads languageSignal so it recomputes on a
  // language switch: react-i18next's `t` keeps a stable reference across
  // switches, so it isn't a trigger on its own.
  const translatedNavItems = useComputed(() => {
    void languageSignal.value
    return visibleNavItems(navItems, resolveCapabilities(capabilitiesSignal.value)).map((item) => ({
      ...item,
      label: t(item.labelKey),
    }))
  })

  const results = useComputed<ResultRow[]>(() => {
    const navRows: ResultRow[] = filterNavItems(translatedNavItems.value, query.value).map((item) => ({
      kind: 'nav',
      rowKey: `nav:${item.key}`,
      label: item.label,
      icon: item.icon,
      view: item.key,
    }))
    const pkgRows: ResultRow[] = filterPackages(installedPackagesSignal.value.packages ?? [], query.value).map((p) => ({
      kind: 'package',
      rowKey: `pkg:${p.isCask ? 'cask' : 'formula'}:${p.name}`,
      label: p.name,
      name: p.name,
      isCask: p.isCask,
    }))
    // The chat panel is a command, not a page, so it is listed beside the pages once it is turned on.
    const label = t('assistant.paletteLabel', { name: ASSISTANT_NAME })
    const q = query.value.trim().toLowerCase()
    const chatRows: ResultRow[] =
      chatEnabledSignal.value && (q === '' || label.toLowerCase().includes(q) || 'assistant chat'.includes(q))
        ? [{ kind: 'assistant', rowKey: 'assistant:chat', label }]
        : []
    // Moving to a new Mac is a command that opens a tab of Maintenance.
    const moveLabel = t('moveMac.title')
    const moveRows: ResultRow[] =
      q === '' || moveLabel.toLowerCase().includes(q) || MOVE_KEYWORDS.some((k) => k.startsWith(q))
        ? [{ kind: 'move', rowKey: 'move:new-mac', label: moveLabel }]
        : []
    // Setting up a project works without Meadow: the scan is local and the card opens in the panel.
    const projectLabel = t('projectSetup.paletteLabel')
    const projectRows: ResultRow[] =
      q === '' || projectLabel.toLowerCase().includes(q) || PROJECT_KEYWORDS.some((k) => k.startsWith(q))
        ? [{ kind: 'project', rowKey: 'project:setup', label: projectLabel }]
        : []
    return [...navRows, ...chatRows, ...projectRows, ...moveRows, ...pkgRows]
  })

  function selectRow(row: ResultRow) {
    if (row.kind === 'nav') {
      onNavigate(row.view)
    } else if (row.kind === 'move') {
      openMoveTab()
      onNavigate('maintenance')
    } else if (row.kind === 'project') {
      // After the palette has closed and given focus back, so the panel's own focus is not overwritten.
      setOpen(false)
      setTimeout(() => void chooseProjectFolder(), 0)
      return
    } else if (row.kind === 'assistant') {
      // After the palette has closed and given focus back, so the panel's own focus is not overwritten.
      setOpen(false)
      setTimeout(openPanel, 0)
      return
    } else {
      detail.value = { name: row.name, isCask: row.isCask }
    }
    setOpen(false)
  }

  // Keeps the keyboard-selected row visible. Runs after Preact has painted the
  // new selection; the mouse doesn't use it so hovering never moves the list.
  function scrollActiveRowIntoView() {
    requestAnimationFrame(() => {
      listEl.peek()?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' })
    })
  }

  function handleInputKeyDown(e: TargetedKeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      activeIndex.value = Math.min(activeIndex.value + 1, results.value.length - 1)
      scrollActiveRowIntoView()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      activeIndex.value = Math.max(activeIndex.value - 1, 0)
      scrollActiveRowIntoView()
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const row = results.value[activeIndex.value]
      if (row) selectRow(row)
    }
  }

  return (
    <>
      <dialog className="modal" ref={dialogRef} onCancel={onCancel} aria-label={t('commandPalette.dialogLabel')}>
        {open.value && <HoldToolbar />}
        <div className="modal-box max-w-lg p-0 overflow-hidden border-primary/50">
          <label className="input input-lg w-full rounded-none border-0 border-b border-base-300 focus-within:outline-hidden">
            <SearchIcon className="size-4 opacity-50" />
            <input
              data-guide="command-palette"
              ref={inputEl}
              type="text"
              role="combobox"
              aria-expanded="true"
              aria-controls="command-palette-list"
              aria-autocomplete="list"
              aria-activedescendant={
                results.value.length > 0 ? `command-palette-option-${activeIndex.value}` : undefined
              }
              aria-label={t('commandPalette.placeholder')}
              placeholder={t('commandPalette.placeholder')}
              value={query.value}
              onInput={(e) => {
                query.value = e.currentTarget.value
                activeIndex.value = 0
              }}
              onKeyDown={handleInputKeyDown}
            />
          </label>
          <div className="sr-only" role="status">
            {results.value.length > 0 ? t('commandPalette.resultCount', { count: results.value.length }) : ''}
          </div>
          {results.value.length === 0 && (
            <div role="status" className="px-4 py-6 text-center text-sm text-base-content/50">
              {packagesLoading ? t('commandPalette.loadingPackages') : t('commandPalette.noMatches')}
            </div>
          )}
          <ul
            ref={listEl}
            id="command-palette-list"
            role="listbox"
            aria-label={t('commandPalette.dialogLabel')}
            className="max-h-80 overflow-y-auto py-2"
          >
            {results.value.map((row, i) => (
              <li
                key={row.rowKey}
                id={`command-palette-option-${i}`}
                role="option"
                aria-selected={i === activeIndex.value}
                data-active={i === activeIndex.value}
                className={`w-full flex items-center gap-2.5 px-4 py-2 text-sm text-left border-l-2 cursor-pointer ${
                  i === activeIndex.value
                    ? 'nav-active border-primary font-semibold'
                    : 'border-transparent hover:bg-base-200'
                }`}
                onMouseEnter={() => (activeIndex.value = i)}
                onClick={() => selectRow(row)}
              >
                {row.kind === 'nav' ? (
                  <row.icon className="size-4 shrink-0 opacity-70" />
                ) : row.kind === 'assistant' ? (
                  <ChatIcon className="size-4 shrink-0 opacity-70" />
                ) : row.kind === 'project' ? (
                  <BrewfileIcon className="size-4 shrink-0 opacity-70" />
                ) : row.kind === 'move' ? (
                  <DownloadIcon className="size-4 shrink-0 opacity-70" />
                ) : (
                  <PackageIcon className="size-4 shrink-0 opacity-70" />
                )}
                <span className="truncate">{row.label}</span>
                {row.kind === 'package' && <TypeBadge isCask={row.isCask} size="xs" className="ml-auto shrink-0" />}
              </li>
            ))}
          </ul>
        </div>
        <DialogBackdrop onClose={() => (open.value = false)} />
      </dialog>

      <PackageDetailModal target={detail.value} onClose={() => (detail.value = null)} onChanged={bump} />
    </>
  )
}
