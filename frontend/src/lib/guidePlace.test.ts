import { describe, expect, it } from 'vitest'
import { holdTime, place, ringBox } from './guidePlace'

const vp = { width: 1000, height: 700 }
const bee = { width: 48, height: 48 }
const tip = { width: 220, height: 60 }

describe('guide placement', () => {
  it('rings the target a little larger', () => {
    expect(ringBox({ left: 100, top: 50, width: 80, height: 30 })).toEqual({ left: 96, top: 46, width: 88, height: 38 })
  })

  it('puts the bee and tip below the target when there is room', () => {
    const p = place({ left: 400, top: 100, width: 100, height: 30 }, bee, tip, vp)
    expect(p.side).toBe('below')
    expect(p.bee.y).toBeGreaterThan(130)
    expect(p.tip.x).toBeGreaterThan(p.bee.x)
  })

  it('stays inside the part of the window the target is in', () => {
    // A page 0..600 wide beside a panel from 600: the tip does not run over the panel.
    const page = { left: 0, top: 56, width: 600, height: 644 }
    const p = place({ left: 400, top: 300, width: 100, height: 30 }, bee, tip, page)
    expect(p.tip.x + tip.width).toBeLessThanOrEqual(600 - 8)
    // And a target in the panel keeps them inside the panel.
    const panel = { left: 600, top: 56, width: 400, height: 644 }
    const q = place({ left: 650, top: 300, width: 100, height: 30 }, bee, tip, panel)
    expect(q.bee.x).toBeGreaterThanOrEqual(600 + 8)
    expect(q.tip.x + tip.width).toBeLessThanOrEqual(1000 - 8)
  })

  it('goes above a target at the bottom of the window', () => {
    const p = place({ left: 400, top: 650, width: 100, height: 30 }, bee, tip, vp)
    expect(p.side).toBe('above')
    expect(p.bee.y + bee.height).toBeLessThanOrEqual(650)
  })

  it('stays inside the window at every edge', () => {
    for (const t of [
      { left: 0, top: 0, width: 40, height: 20 },
      { left: 960, top: 0, width: 40, height: 20 },
      { left: 0, top: 680, width: 40, height: 20 },
      { left: 960, top: 680, width: 40, height: 20 },
    ]) {
      const p = place(t, bee, tip, vp)
      for (const [pt, s] of [
        [p.bee, bee],
        [p.tip, tip],
      ] as const) {
        expect(pt.x).toBeGreaterThanOrEqual(0)
        expect(pt.y).toBeGreaterThanOrEqual(0)
        expect(pt.x + s.width).toBeLessThanOrEqual(vp.width)
        expect(pt.y + s.height).toBeLessThanOrEqual(vp.height)
      }
    }
  })

  it('puts a wide tip under the bee in a narrow window', () => {
    const p = place(
      { left: 100, top: 100, width: 100, height: 30 },
      bee,
      { width: 280, height: 50 },
      { width: 300, height: 600 }
    )
    expect(p.tip.x + 280).toBeLessThanOrEqual(300)
    expect(p.tip.y).toBeGreaterThan(p.bee.y)
  })

  it('gives longer tips longer, up to a limit', () => {
    expect(holdTime('')).toBe(5000)
    expect(holdTime('x'.repeat(40))).toBe(7000)
    expect(holdTime('x'.repeat(1000))).toBe(12000)
  })
})
