import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { useSignalRef } from '@preact/signals/utils'
import { dismissPointer, pointerAnnouncementSignal, pointingSignal } from '../context/GuideCursorSignal'
import { findGuideElement, ringTarget } from '../lib/guide'
import { place, type Placement } from '../lib/guidePlace'
import PixelBee from './PixelBee'

/** The part of the window the target is in: the page or the chat panel, else the whole window. */
function pointerArea(el: Element) {
  const part = el.closest('main, #assistant-panel')
  if (part) {
    const r = part.getBoundingClientRect()
    if (r.width > 0 && r.height > 0) return { left: r.left, top: r.top, width: r.width, height: r.height }
  }
  return { width: window.innerWidth, height: window.innerHeight }
}

const BEE = 48 // PixelBee at scale 3
const TIP_MAX_WIDTH = 256

const reducedMotion = () =>
  typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Where the bee starts its flight: just above the message box if the chat panel is open (the panel's own bee
 * sits in its header, and two bees never overlap), else the bottom right of the window.
 */
function flightOrigin(): { x: number; y: number } {
  const input = document.querySelector('#assistant-panel [data-guide="assistant-input"]')?.getBoundingClientRect()
  if (input && input.width > 0) return { x: input.left + 8, y: Math.max(0, input.top - BEE - 12) }
  const panel = document.getElementById('assistant-panel')?.getBoundingClientRect()
  if (panel && panel.width > 0) return { x: panel.left + 16, y: panel.top + 24 }
  return { x: window.innerWidth - BEE - 16, y: window.innerHeight - BEE - 16 }
}

/**
 * Meadow's pointer (docs/assistant.md, "Pointing"). The 8-bit bee flies from the chat panel to a control,
 * a gold ring pulses around it and a tip says what to do. It only shows: it never clicks, takes focus or
 * blocks a click, and it goes on a click, Escape or after a few seconds. With reduced motion there is no
 * flight, only the ring and tip. It is a popover, so it sits above open dialogs too.
 */
export default function GuideCursor() {
  const pointing = pointingSignal.value
  const rootEl = useSignalRef<HTMLDivElement | null>(null)
  const tipEl = useSignalRef<HTMLDivElement | null>(null)
  const placement = useSignal<Placement | null>(null)
  /** Where the bee is drawn. It starts at the flight's origin, then moves to the placement. */
  const flying = useSignal<{ x: number; y: number } | null>(null)
  const settled = useSignal(false)

  // The popover goes on the top layer while there is something to show.
  useSignalEffect(() => {
    const el = rootEl.value
    const on = pointingSignal.value !== null
    if (!el || typeof el.showPopover !== 'function') return
    untracked(() => {
      try {
        if (on && !el.matches(':popover-open')) el.showPopover()
        if (!on && el.matches(':popover-open')) el.hidePopover()
      } catch {
        // Already in the state asked for.
      }
    })
  })

  // Find the control, bring it into view, place the ring, bee and tip, and keep them on it.
  useSignalEffect(() => {
    const p = pointingSignal.value
    if (!p) {
      untracked(() => {
        placement.value = null
        flying.value = null
        settled.value = false
      })
      return
    }
    return untracked(() => {
      const target = findGuideElement(p.id)
      if (!target) {
        dismissPointer()
        return
      }
      const box = ringTarget(target)
      box.scrollIntoView?.({ block: 'center', inline: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' })
      const measure = () => {
        const el = findGuideElement(p.id)
        if (!el) return
        const r = ringTarget(el).getBoundingClientRect()
        const tip = tipEl.peek()?.getBoundingClientRect()
        const next = place(
          { left: r.left, top: r.top, width: r.width, height: r.height },
          { width: BEE, height: BEE },
          { width: Math.min(tip?.width || TIP_MAX_WIDTH, TIP_MAX_WIDTH), height: tip?.height || 56 },
          pointerArea(el)
        )
        placement.value = next
        return next
      }
      const first = measure()
      if (first) {
        if (reducedMotion()) {
          flying.value = first.bee
          settled.value = true
        } else {
          flying.value = flightOrigin()
          settled.value = false
          // Two frames: the first paints the start, the second moves, so the move is a transition.
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              const now = measure()
              if (now) flying.value = now.bee
              settled.value = true
            })
          )
        }
      }
      const follow = () => {
        const now = measure()
        if (now && settled.peek()) flying.value = now.bee
      }
      window.addEventListener('scroll', follow, true)
      window.addEventListener('resize', follow)
      const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(follow)
      ro?.observe(document.documentElement)
      const timer = setTimeout(dismissPointer, p.holdMs)
      // A click anywhere dismisses it, and still reaches what was clicked. Escape dismisses the pointer
      // before it closes anything else.
      const onPointer = () => dismissPointer()
      const onKey = (e: KeyboardEvent) => {
        if (e.key !== 'Escape') return
        e.stopPropagation()
        dismissPointer()
      }
      document.addEventListener('pointerdown', onPointer, true)
      document.addEventListener('keydown', onKey, true)
      return () => {
        clearTimeout(timer)
        window.removeEventListener('scroll', follow, true)
        window.removeEventListener('resize', follow)
        ro?.disconnect()
        document.removeEventListener('pointerdown', onPointer, true)
        document.removeEventListener('keydown', onKey, true)
      }
    })
  })

  const pl = placement.value
  const bee = flying.value
  const moving = !reducedMotion() && settled.value
  return (
    <>
      {/* Spoken once when the pointer appears. The drawing itself is hidden from assistive tech. */}
      <div className="sr-only" role="status" aria-live="polite" data-testid="guide-live">
        {pointing ? pointerAnnouncementSignal.value : ''}
      </div>
      <div
        ref={rootEl}
        // popover keeps this in the top layer, above dialogs. The reset removes the browser's popover box.
        {...({ popover: 'manual' } as object)}
        data-testid="guide-cursor"
        aria-hidden="true"
        className="guide-cursor pointer-events-none fixed inset-0 m-0 h-screen w-screen overflow-visible border-0 bg-transparent p-0"
        hidden={!pointing}
      >
        {pointing && pl && (
          <>
            <div
              className="guide-ring"
              data-testid="guide-ring"
              style={{
                left: `${pl.ring.left}px`,
                top: `${pl.ring.top}px`,
                width: `${pl.ring.width}px`,
                height: `${pl.ring.height}px`,
              }}
            />
            {bee && (
              <div
                className={`guide-bee ${moving ? 'guide-bee-flying' : ''}`}
                data-testid="guide-bee"
                style={{ transform: `translate(${bee.x}px, ${bee.y}px)` }}
              >
                <PixelBee pose="busy" scale={3} />
              </div>
            )}
            <div
              ref={tipEl}
              className="guide-tip"
              data-testid="guide-tip"
              style={{ left: `${pl.tip.x}px`, top: `${pl.tip.y}px`, maxWidth: `${TIP_MAX_WIDTH}px` }}
            >
              {pointing.tip}
            </div>
          </>
        )}
      </div>
    </>
  )
}
