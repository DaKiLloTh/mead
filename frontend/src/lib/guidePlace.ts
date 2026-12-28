// Where the pointer's parts go, as plain geometry so it can be tested: the ring around the target, the
// bee beside it and the tip bubble. All in viewport pixels (position: fixed).

export interface Box {
  left: number
  top: number
  width: number
  height: number
}
export interface Size {
  width: number
  height: number
}
export interface Point {
  x: number
  y: number
}

export const RING_PAD = 4
const GAP = 10
const EDGE = 8

/** The ring: the target's box, a little larger. */
export function ringBox(target: Box): Box {
  return {
    left: target.left - RING_PAD,
    top: target.top - RING_PAD,
    width: target.width + RING_PAD * 2,
    height: target.height + RING_PAD * 2,
  }
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, Math.max(lo, hi)))

export interface Placement {
  ring: Box
  /** Top left of the bee. */
  bee: Point
  /** Top left of the tip bubble. */
  tip: Point
  /** Which side of the target the bee and tip are on. */
  side: 'below' | 'above'
}

/**
 * The bee sits at the target's corner on the side with room, and the tip bubble beside it. Below the target
 * unless that runs off the window, then above. Both are kept inside the window.
 */
export function place(target: Box, bee: Size, tip: Size, area: Size & { left?: number; top?: number }): Placement {
  // The area is the window, or the part of it the target lives in (the page, or the chat panel), so the bee and tip
  // stay beside what they point at instead of covering the other side.
  const x0 = area.left ?? 0
  const y0 = area.top ?? 0
  const viewport = { width: x0 + area.width, height: y0 + area.height }
  const ring = ringBox(target)
  const room = (side: 'below' | 'above') =>
    side === 'below' ? viewport.height - (ring.top + ring.height) : ring.top - y0
  const need = Math.max(bee.height, tip.height) + GAP + EDGE
  const side = room('below') >= need || room('below') >= room('above') ? 'below' : 'above'
  const y = side === 'below' ? ring.top + ring.height + GAP : ring.top - GAP - Math.max(bee.height, tip.height)
  const beeLeft = clamp(ring.left + ring.width / 2 - bee.width / 2, x0 + EDGE, viewport.width - bee.width - EDGE)
  const besideBee = beeLeft + bee.width + GAP / 2
  const tipFits = besideBee + tip.width <= viewport.width - EDGE
  const tipLeft = besideBee
  // A tip too wide to sit beside the bee goes under it instead.
  return {
    ring,
    bee: { x: beeLeft, y: clamp(y, y0 + EDGE, viewport.height - bee.height - EDGE) },
    tip: tipFits
      ? { x: tipLeft, y: clamp(y, y0 + EDGE, viewport.height - tip.height - EDGE) }
      : {
          x: clamp(beeLeft, x0 + EDGE, viewport.width - tip.width - EDGE),
          y: clamp(y + bee.height + 4, y0 + EDGE, viewport.height - tip.height - EDGE),
        },
    side,
  }
}

/** How long a pointer stays when nothing else dismisses it. Longer tips get longer to read. */
export function holdTime(tip: string): number {
  return Math.min(12000, 5000 + tip.length * 50)
}
