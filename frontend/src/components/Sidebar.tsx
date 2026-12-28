import type { VNode } from 'preact'
import { useSignal, useSignalEffect } from '@preact/signals'
import { useSignalRef } from '@preact/signals/utils'
import { useTranslation } from 'react-i18next'
import brandBee from '../assets/brand-bee.svg'
import { chatEnabledSignal, panelOpenSignal, togglePanel } from '../context/AssistantChatSignal'
import { ASSISTANT_NAME } from '../lib/assistantName'
import { fullscreenSignal } from '../context/FullscreenSignal'
import { useCapabilities } from '../context/CapabilitiesSignal'
import { visibleNavItems } from '../lib/navCapabilities'
import {
  AppWindowIcon,
  ChatIcon,
  ClockIcon,
  DashboardIcon,
  GearIcon,
  GridIcon,
  ImportIcon,
  LayersIcon,
  PackageIcon,
  SearchIcon,
  ServerIcon,
  ShieldIcon,
  StoreIcon,
  TapIcon,
  TrendingIcon,
  WrenchIcon,
} from './Icons'

export type ViewKey =
  | 'dashboard'
  | 'installed'
  | 'search'
  | 'discover'
  | 'collections'
  | 'updates'
  | 'applications'
  | 'taps'
  | 'services'
  | 'adopt'
  | 'appstore'
  | 'security'
  | 'maintenance'
  | 'history'
  | 'settings'

export interface NavItem {
  key: ViewKey
  labelKey: string
  icon: (p: { className?: string }) => VNode
}

interface NavGroup {
  titleKey: string
  items: NavItem[]
}

const groups: NavGroup[] = [
  { titleKey: '', items: [{ key: 'dashboard', labelKey: 'nav.items.dashboard', icon: DashboardIcon }] },
  {
    titleKey: 'nav.groupPackages',
    items: [
      { key: 'installed', labelKey: 'nav.items.installed', icon: PackageIcon },
      { key: 'search', labelKey: 'nav.items.search', icon: SearchIcon },
      { key: 'discover', labelKey: 'nav.items.discover', icon: TrendingIcon },
      { key: 'collections', labelKey: 'nav.items.collections', icon: GridIcon },
      { key: 'updates', labelKey: 'nav.items.updates', icon: LayersIcon },
      { key: 'applications', labelKey: 'nav.items.applications', icon: AppWindowIcon },
    ],
  },
  {
    titleKey: 'nav.groupSystem',
    items: [
      { key: 'taps', labelKey: 'nav.items.taps', icon: TapIcon },
      { key: 'services', labelKey: 'nav.items.services', icon: ServerIcon },
      { key: 'adopt', labelKey: 'nav.items.adopt', icon: ImportIcon },
      { key: 'appstore', labelKey: 'nav.items.appstore', icon: StoreIcon },
    ],
  },
  {
    titleKey: 'nav.groupCare',
    items: [
      { key: 'security', labelKey: 'nav.items.security', icon: ShieldIcon },
      { key: 'maintenance', labelKey: 'nav.items.maintenance', icon: WrenchIcon },
      { key: 'history', labelKey: 'nav.items.history', icon: ClockIcon },
    ],
  },
]

/** Nav button: rounded, with a gold marker on the sidebar's edge when it is the current view. */
const navButton =
  'relative rounded-field [@media(max-height:760px)]:py-1 motion-reduce:transition-none border border-transparent text-base-content/90 hover:bg-surface-hi'
const navButtonActive =
  'menu-active border-base-300 font-semibold before:absolute before:-left-2 before:top-2 before:bottom-2 before:w-[3px] before:rounded-r-full before:bg-primary'

const settingsItem: NavItem = { key: 'settings', labelKey: 'nav.items.settings', icon: GearIcon }

/** Every navigable view, in display order (sidebar groups, then Settings). */
export const navItems: NavItem[] = [...groups.flatMap((g) => g.items), settingsItem]

interface Props {
  view: ViewKey
  onSelect: (v: ViewKey) => void
  /** Fired when the pointer enters a nav item, before it's actually clicked -- see App.tsx's handleNavHover. */
  onHover?: (v: ViewKey) => void
  outdatedCount: number
}

export default function Sidebar({ view, onSelect, onHover, outdatedCount }: Props) {
  const { t } = useTranslation()
  const capabilities = useCapabilities()
  const trafficLights = capabilities.hasFloatingTitleBar && !fullscreenSignal.value
  const listEl = useSignalRef<HTMLDivElement | null>(null)
  // Whether more items are hidden above or below, for the edge fades.
  const moreAbove = useSignal(false)
  const moreBelow = useSignal(false)
  useSignalEffect(() => {
    const el = listEl.value
    if (!el) return
    const measure = () => {
      moreAbove.value = el.scrollTop > 2
      moreBelow.value = el.scrollTop + el.clientHeight < el.scrollHeight - 2
    }
    measure()
    el.addEventListener('scroll', measure, { passive: true })
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    ro?.observe(el)
    if (el.firstElementChild) ro?.observe(el.firstElementChild)
    return () => {
      el.removeEventListener('scroll', measure)
      ro?.disconnect()
    }
  })
  return (
    <nav
      aria-label={t('nav.sidebarLabel')}
      className="w-56 shrink-0 bg-sidebar backdrop-blur-xl border-r border-base-300 flex flex-col"
    >
      {/* macOS paints the traffic lights over the page at a fixed spot (see
          main.go's mac.Options), so this row is sized in pixels to line up
          with them at every text size. They're hidden in full screen, and
          Linux has its own title bar above the page. */}
      <div
        className={`drag-region shrink-0 flex items-center gap-2 px-4 ${
          capabilities.hasFloatingTitleBar ? 'h-[52px]' : 'pt-2 pb-3'
        } ${trafficLights ? 'pl-[90px]' : ''}`}
      >
        <img src={brandBee} alt="" aria-hidden="true" className="size-7 shrink-0" />
        <span className="font-wordmark text-3xl leading-none tracking-tight text-primary">{t('nav.brand')}</span>
      </div>
      <div className="relative flex-1 min-h-0">
        <div
          aria-hidden="true"
          data-testid="sidebar-fade-top"
          className={`pointer-events-none absolute inset-x-0 top-0 z-10 h-6 bg-linear-to-b from-sidebar to-transparent transition-opacity ${
            moreAbove.value ? 'opacity-100' : 'opacity-0'
          }`}
        />
        <div
          ref={listEl}
          className="h-full overflow-y-auto snap-y snap-proximity scroll-py-2"
          data-testid="sidebar-list"
        >
          {groups.map((group, gi) => {
            const items = visibleNavItems(group.items, capabilities)
            if (items.length === 0) return null
            return (
              <ul key={gi} className="menu p-2 gap-0.5 w-full">
                {group.titleKey && (
                  <li className="menu-title text-[11px] font-semibold uppercase tracking-[0.09em]">
                    {t(group.titleKey)}
                  </li>
                )}
                {items.map((item) => {
                  const Icon = item.icon
                  return (
                    <li key={item.key} className="snap-start">
                      <button
                        type="button"
                        data-guide={`nav-${item.key}`}
                        // The list scrolls when the window is short or the text is big, so an
                        // active item that is out of view (opened from the palette) is brought in.
                        ref={(el) => {
                          if (view === item.key) el?.scrollIntoView?.({ block: 'nearest' })
                        }}
                        className={`${navButton} ${view === item.key ? navButtonActive : ''}`}
                        aria-current={view === item.key ? 'page' : undefined}
                        onMouseEnter={() => onHover?.(item.key)}
                        onClick={() => onSelect(item.key)}
                      >
                        <Icon className="size-4" />
                        {t(item.labelKey)}
                        {item.key === 'updates' && outdatedCount > 0 && (
                          <span className="badge badge-sm badge-primary font-semibold ml-auto">{outdatedCount}</span>
                        )}
                      </button>
                    </li>
                  )
                })}
              </ul>
            )
          })}
        </div>
        <div
          aria-hidden="true"
          data-testid="sidebar-fade-bottom"
          className={`pointer-events-none absolute inset-x-0 bottom-0 z-10 h-8 bg-linear-to-t from-sidebar to-transparent transition-opacity ${
            moreBelow.value ? 'opacity-100' : 'opacity-0'
          }`}
        />
      </div>
      <ul className="menu p-2 gap-0.5 shrink-0 w-full">
        {/* The window's own toolbar on macOS has no room for the chat button, so it sits here. */}
        {capabilities.hasNativeToolbar && chatEnabledSignal.value && (
          <li>
            <button
              data-guide="nav-assistant"
              type="button"
              className={`${navButton} ${panelOpenSignal.value ? navButtonActive : ''}`}
              aria-expanded={panelOpenSignal.value}
              aria-controls="assistant-panel"
              onClick={togglePanel}
            >
              <ChatIcon className="size-4" />
              {ASSISTANT_NAME}
            </button>
          </li>
        )}
        <li>
          <button
            type="button"
            data-guide="nav-settings"
            className={`${navButton} ${view === 'settings' ? navButtonActive : ''}`}
            aria-current={view === 'settings' ? 'page' : undefined}
            onClick={() => onSelect('settings')}
          >
            <settingsItem.icon className="size-4" />
            {t(settingsItem.labelKey)}
          </button>
        </li>
      </ul>
    </nav>
  )
}
