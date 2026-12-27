import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { bodyRows, GRID, PIXEL_POSES, runs, wingRows } from './pixelBee'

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

describe('motion', () => {
  const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8')
  it('stops every pixel bee animation when the user prefers reduced motion', () => {
    const block =
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.pixel-bee \.px-all,[^}]*\.px-wings-up,[^}]*\.px-wings-down \{\s*animation: none !important;/
    expect(css).toMatch(block)
  })
})
