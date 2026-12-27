import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { useSignalRef } from '@preact/signals/utils'
import { useTranslation } from 'react-i18next'
import { ClockIcon } from './Icons'

export const SNOOZE_OPTIONS = [
  { labelKey: 'updates.snoozeOneDay', days: 1 },
  { labelKey: 'updates.snoozeOneWeek', days: 7 },
  { labelKey: 'updates.snoozeOneMonth', days: 30 },
]

/**
 * Where to put a menu of the given measured size, in window coordinates: under
 * the button, or above it when there isn't room below, lined up with its right
 * edge and kept on screen.
 */
export function menuPosition(
  button: { top: number; bottom: number; right: number },
  viewport: { width: number; height: number },
  size: { width: number; height: number }
) {
  const below = button.bottom + 4
  const top = below + size.height > viewport.height ? Math.max(4, button.top - 4 - size.height) : below
  const left = Math.min(Math.max(4, button.right - size.width), viewport.width - size.width - 4)
  return { top, left }
}

/**
 * The clock button on an update row and its snooze choices. The menu is fixed
 * to the window, so the table's scrolling box can't cut it off on the last rows.
 */
export default function SnoozeMenu({ onSnooze, guide }: { onSnooze: (days: number) => void; guide?: string }) {
  const { t } = useTranslation()
  const button = useSignalRef<HTMLButtonElement | null>(null)
  const menu = useSignalRef<HTMLUListElement | null>(null)
  const open = useSignal(false)
  const at = useSignal<{ top: number; left: number } | null>(null)

  function close(refocus = false) {
    open.value = false
    at.value = null
    if (refocus) button.peek()?.focus()
  }

  // Measure the menu and put it by the button. Shown straight away, because a
  // hidden element can't take focus and the re-render comes later.
  function place(el: HTMLElement) {
    const btn = button.peek()
    if (!btn) return
    const pos = menuPosition(
      btn.getBoundingClientRect(),
      { width: window.innerWidth, height: window.innerHeight },
      { width: el.offsetWidth, height: el.offsetHeight }
    )
    at.value = pos
    el.style.top = `${pos.top}px`
    el.style.left = `${pos.left}px`
    el.style.visibility = 'visible'
  }

  // Once the menu has rendered, place it and focus the first option.
  useSignalEffect(() => {
    const el = menu.value
    if (!el) return
    untracked(() => {
      place(el)
      el.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    })
  })

  function onMenuKey(e: KeyboardEvent) {
    const items = Array.from(menu.peek()?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])
    const i = items.indexOf(document.activeElement as HTMLElement)
    let next = -1
    if (e.key === 'ArrowDown') next = (i + 1) % items.length
    else if (e.key === 'ArrowUp') next = (i - 1 + items.length) % items.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = items.length - 1
    else if (e.key === 'Escape') {
      e.preventDefault()
      close(true)
      return
    } else if (e.key === 'Tab') {
      close()
      return
    }
    if (next >= 0) {
      e.preventDefault()
      items[next].focus()
    }
  }

  useSignalEffect(() => {
    if (!open.value) return
    return untracked(() => {
      const closeIt = () => close()
      const onPointer = (e: PointerEvent) => {
        const target = e.target as Node
        if (!menu.peek()?.contains(target) && !button.peek()?.contains(target)) closeIt()
      }
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') close(true)
      }
      // Close when scrolling moves the button, so the menu doesn't float away
      // from it. A scroll that leaves the button where it was (such as the
      // one focusing it can cause just before the menu opens) is ignored.
      const startTop = button.peek()?.getBoundingClientRect().top
      const onScroll = () => {
        if (button.peek()?.getBoundingClientRect().top !== startTop) closeIt()
      }
      // A resize moves the menu with its button instead of closing it.
      const onResize = () => {
        const el = menu.peek()
        if (el) place(el)
      }
      document.addEventListener('pointerdown', onPointer)
      document.addEventListener('keydown', onKey)
      window.addEventListener('scroll', onScroll, true)
      window.addEventListener('resize', onResize)
      return () => {
        document.removeEventListener('pointerdown', onPointer)
        document.removeEventListener('keydown', onKey)
        window.removeEventListener('scroll', onScroll, true)
        window.removeEventListener('resize', onResize)
      }
    })
  })

  return (
    <>
      <button
        ref={button}
        type="button"
        data-guide={guide}
        className="btn btn-xs btn-ghost"
        title={t('updates.snoozeTooltip')}
        aria-haspopup="menu"
        aria-expanded={open.value}
        onClick={(e) => {
          e.stopPropagation()
          if (open.peek()) close()
          else open.value = true
        }}
      >
        <ClockIcon className="size-3.5" />
      </button>
      {open.value && (
        <ul
          ref={menu}
          role="menu"
          className="menu menu-sm bg-surface-hi rounded-box z-50 w-32 p-1 shadow-card border border-base-300 fixed"
          onKeyDown={onMenuKey}
          style={{ top: at.value?.top ?? 0, left: at.value?.left ?? 0, visibility: at.value ? 'visible' : 'hidden' }}
        >
          {SNOOZE_OPTIONS.map((o) => (
            <li key={o.days}>
              <button
                type="button"
                role="menuitem"
                onClick={(e) => {
                  e.stopPropagation()
                  close(true)
                  onSnooze(o.days)
                }}
              >
                {t(o.labelKey)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
