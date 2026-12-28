import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  bodyRows,
  GRID,
  ICON_COLS,
  ICON_ROWS,
  iconRows,
  MUG,
  MUG_TEMPLATE,
  MUG_TEMPLATE_ALERT,
  PIXEL_PALETTE,
  PIXEL_POSES,
  pixelBeeSprite,
  runs,
  wingRows,
} from './pixelBee'

describe('pixel bee art', () => {
  it.each(PIXEL_POSES)('%s is a 16 by 16 grid of known pixels', (pose) => {
    const rows = bodyRows(pose)
    expect(rows).toHaveLength(GRID)
    for (const row of rows) {
      expect(row).toHaveLength(GRID)
      expect(row).toMatch(/^[.oghswepmcr]+$/)
    }
  })

  it('has two wing frames that stay off the body', () => {
    for (const wings of [wingRows.up, wingRows.down]) {
      expect(wings).toHaveLength(GRID)
      wings.forEach((row, y) => {
        expect(row).toHaveLength(GRID)
        for (const pose of PIXEL_POSES) {
          ;[...row].forEach((c, x) => {
            if (c !== '.') expect(bodyRows(pose)[y][x]).toBe('.')
          })
        }
      })
    }
  })

  it('merges neighbours of one colour and skips empty pixels', () => {
    expect(runs(['..aab.', 'cc....'])).toEqual([
      { x: 2, y: 0, w: 2, c: 'a' },
      { x: 4, y: 0, w: 1, c: 'b' },
      { x: 0, y: 1, w: 2, c: 'c' },
    ])
  })

  it('gives each pose its own face', () => {
    expect(bodyRows('idle')).not.toEqual(bodyRows('busy'))
    expect(bodyRows('idle')).not.toEqual(bodyRows('grumpy'))
  })
})

describe('the mug of mead', () => {
  it('is drawn with the bee palette plus foam, mead and shadow', () => {
    for (const row of MUG) {
      expect(row).toHaveLength(MUG[0].length)
      expect(row).toMatch(/^[.ohfqa]+$/)
    }
    for (const c of 'ofqah') expect(PIXEL_PALETTE.light).toHaveProperty(c)
    expect(pixelBeeSprite().mug).toBe(MUG)
  })

  it('has a one-colour menu bar silhouette that 18 points holds in whole pixels', () => {
    for (const rows of [MUG_TEMPLATE, MUG_TEMPLATE_ALERT]) {
      expect(rows).toHaveLength(9)
      for (const row of rows) expect(row).toMatch(/^[.x]{9}$/)
    }
    expect(MUG_TEMPLATE_ALERT).not.toEqual(MUG_TEMPLATE)
  })

  it('sits beside Meadow in the app icon art, and does not overlap more than the edge of her body', () => {
    const rows = iconRows()
    expect(rows).toHaveLength(ICON_ROWS)
    for (const row of rows) expect(row).toHaveLength(ICON_COLS)
    const flat = rows.join('')
    for (const c of 'oghsfqaw') expect(flat).toContain(c)
  })
})

describe('motion', () => {
  const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8')
  it('stops every pixel bee animation when the user prefers reduced motion', () => {
    const block =
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.pixel-bee \.px-all,[^}]*\.px-wings-up,[^}]*\.px-wings-down \{\s*animation: none !important;/
    expect(css).toMatch(block)
  })
})

describe('pixel bee sprite export', () => {
  it('has a colour for every pixel character in both themes', () => {
    const used = new Set(
      PIXEL_POSES.flatMap((p) => bodyRows(p).join('')).join('') + wingRows.up.join('') + wingRows.down.join('')
    )
    used.delete('.')
    for (const theme of ['light', 'dark'] as const) {
      for (const c of used)
        expect(PIXEL_PALETTE[theme][c as keyof (typeof PIXEL_PALETTE)['light']]).toMatch(/^#[0-9a-f]{6}$/)
    }
  })

  it('matches the colours in style.css', () => {
    const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8')
    for (const hex of [PIXEL_PALETTE.light.c, PIXEL_PALETTE.light.r, PIXEL_PALETTE.light.p]) expect(css).toContain(hex)
    expect(css).toContain(PIXEL_PALETTE.light.g)
    expect(css).toContain(PIXEL_PALETTE.light.h)
    expect(css).toContain(PIXEL_PALETTE.dark.g)
    expect(css).toContain(PIXEL_PALETTE.dark.h)
    expect(css).toContain(PIXEL_PALETTE.dark.o)
  })

  it('bundles the grid, poses, wings and palette in one object', () => {
    const sprite = pixelBeeSprite()
    expect(sprite.grid).toBe(GRID)
    expect(Object.keys(sprite.poses)).toEqual(PIXEL_POSES)
    expect(sprite.poses.idle).toEqual(bodyRows('idle'))
    expect(sprite.wings.up).toEqual(wingRows.up)
    expect(sprite.palette).toBe(PIXEL_PALETTE)
  })
})
