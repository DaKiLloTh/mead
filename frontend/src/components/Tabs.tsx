import type { ComponentChildren } from 'preact'

export interface TabItem<T extends string> {
  id: T
  label: ComponentChildren
  /** Guide id for this one tab. */
  guide?: string
}

interface TabsProps<T extends string> {
  /** Prefix for the element ids, unique on the page. Pair with a `TabPanel` using the same value. */
  idBase: string
  items: TabItem<T>[]
  value: T
  onChange: (id: T) => void
  /** Id of the panel these tabs control, when it is not `${idBase}-panel`. */
  panelId?: string
  /** Accessible name for the tab list, for when the page has more than one. */
  label?: string
  /** Stable id for the guide (lib/guide.ts), so the assistant can point at these tabs. */
  guide?: string
  /** daisyUI tab list classes, e.g. "tabs tabs-box tabs-sm w-fit mb-4". */
  className?: string
}

export const tabId = (idBase: string, id: string) => `${idBase}-tab-${id}`

/**
 * The one tab strip used across the app: role=tablist with tabs that carry
 * aria-selected and aria-controls, a roving tabindex (only the selected tab is
 * a tab stop) and ArrowLeft/ArrowRight/Home/End to move and select.
 */
export default function Tabs<T extends string>({
  idBase,
  items,
  value,
  onChange,
  label,
  className,
  panelId,
  guide,
}: TabsProps<T>) {
  function onKeyDown(e: KeyboardEvent) {
    const last = items.length - 1
    const buttons = (e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="tab"]')
    // Move from the tab that has focus, which is the selected one unless a script moved it.
    const focused = [...buttons].indexOf(document.activeElement as HTMLElement)
    const current = focused >= 0 ? focused : items.findIndex((it) => it.id === value)
    let next = -1
    if (e.key === 'ArrowRight') next = current >= last ? 0 : current + 1
    else if (e.key === 'ArrowLeft') next = current <= 0 ? last : current - 1
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = last
    if (next < 0) return
    e.preventDefault()
    buttons[next]?.focus()
    onChange(items[next].id)
  }

  return (
    <div
      role="tablist"
      data-guide={guide}
      aria-label={label}
      className={className ?? 'tabs tabs-box tabs-sm w-fit'}
      onKeyDown={onKeyDown}
    >
      {items.map((it) => {
        const selected = it.id === value
        return (
          <button
            key={it.id}
            type="button"
            role="tab"
            id={tabId(idBase, it.id)}
            data-guide={it.guide}
            aria-selected={selected}
            aria-controls={panelId ?? `${idBase}-panel`}
            tabIndex={selected ? 0 : -1}
            className={`tab ${selected ? 'tab-active' : ''}`}
            onClick={() => onChange(it.id)}
          >
            {it.label}
          </button>
        )
      })}
    </div>
  )
}

interface TabPanelProps {
  idBase: string
  /** The selected tab id; names the panel after its tab. */
  value: string
  className?: string
  children: ComponentChildren
}

/** The content the tab strip controls. Always rendered so aria-controls resolves. */
export function TabPanel({ idBase, value, className, children }: TabPanelProps) {
  return (
    <div role="tabpanel" id={`${idBase}-panel`} aria-labelledby={tabId(idBase, value)} className={className}>
      {children}
    </div>
  )
}
