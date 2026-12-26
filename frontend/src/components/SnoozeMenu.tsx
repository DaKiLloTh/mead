import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { useSignalRef } from '@preact/signals/utils'
import { useTranslation } from 'react-i18next'
import { ClockIcon } from './Icons'

export const SNOOZE_OPTIONS = [
  { labelKey: 'updates.snoozeOneDay', days: 1 },
  { labelKey: 'updates.snoozeOneWeek', days: 7 },
  { labelKey: 'updates.snoozeOneMonth', days: 30 },
]

const MENU_WIDTH = 128
const MENU_HEIGHT = 112

/**
 * Where to put the menu, in window coordinates: under the button, or above it
 * when there isn't room below, lined up with its right edge and kept on screen.
 */
export function menuPosition(
  button: { top: number; bottom: number; right: number },
  viewport: { width: number; height: number }
) {
  const below = button.bottom + 4
  const top = below + MENU_HEIGHT > viewport.height ? Math.max(4, button.top - 4 - MENU_HEIGHT) : below
  const left = Math.min(Math.max(4, button.right - MENU_WIDTH), viewport.width - MENU_WIDTH - 4)
  return { top, left }
}

/**
 * The clock button on an update row and its snooze choices. The menu is fixed
 * to the window, so the table's scrolling box can't cut it off on the last rows.
 */
export default function SnoozeMenu({ onSnooze }: { onSnooze: (days: number) => void }) {
  const { t } = useTranslation()
  const button = useSignalRef<HTMLButtonElement | null>(null)
  const menu = useSignalRef<HTMLUListElement | null>(null)
  const at = useSignal<{ top: number; left: number } | null>(null)

  function toggle() {
    const el = button.peek()
    if (at.peek() || !el) {
      at.value = null
      return
    }
    at.value = menuPosition(el.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight })
  }

  useSignalEffect(() => {
    if (!at.value) return
    return untracked(() => {
      const close = () => (at.value = null)
      const onPointer = (e: PointerEvent) => {
        const target = e.target as Node
        if (!menu.peek()?.contains(target) && !button.peek()?.contains(target)) close()
      }
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') close()
      }
      document.addEventListener('pointerdown', onPointer)
      document.addEventListener('keydown', onKey)
      window.addEventListener('scroll', close, true)
      window.addEventListener('resize', close)
      return () => {
        document.removeEventListener('pointerdown', onPointer)
        document.removeEventListener('keydown', onKey)
        window.removeEventListener('scroll', close, true)
        window.removeEventListener('resize', close)
      }
    })
  })

  return (
    <>
      <button
        ref={button}
        type="button"
        className="btn btn-xs btn-ghost"
        title={t('updates.snoozeTooltip')}
        aria-haspopup="menu"
        aria-expanded={!!at.value}
        onClick={(e) => {
          e.stopPropagation()
          toggle()
        }}
      >
        <ClockIcon className="size-3.5" />
      </button>
      {at.value && (
        <ul
          ref={menu}
          role="menu"
          className="menu menu-sm bg-base-100 rounded-box z-50 w-32 p-1 shadow border border-base-300 fixed"
          style={{ top: at.value.top, left: at.value.left }}
        >
          {SNOOZE_OPTIONS.map((o) => (
            <li key={o.days}>
              <a
                role="menuitem"
                onClick={(e) => {
                  e.stopPropagation()
                  at.value = null
                  onSnooze(o.days)
                }}
              >
                {t(o.labelKey)}
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
