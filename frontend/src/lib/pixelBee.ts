// The assistant's avatar: the mead bee as 16x16 pixel art. One character per pixel:
//   o outline (--bee-edge)   g gold   h gold highlight   s stripe
//   w wing   e eye white   p pupil   m brow and mouth   c cheek   r grumpy cheek
// A pose is the body with its face rows replaced, plus the two wing frames.

export type PixelPose = 'idle' | 'busy' | 'grumpy'
export const PIXEL_POSES: PixelPose[] = ['idle', 'busy', 'grumpy']
export const GRID = 16

const BODY = [
  '....o......o....',
  '.....o....o.....',
  '....oooooooo....',
  '...oghhhhhhgo...',
  '..oggggggggggo..',
  '..ogmmggggmmgo..',
  '..ogepmggmpego..',
  '..ogepggggpego..',
  '..ogcgmmmmgcgo..',
  '...oggggggggo...',
  '...osssssssso...',
  '...oggggggggo...',
  '...osssssssso...',
  '....oggggggo....',
  '.....oooooo.....',
  '.....o....o.....',
]

// Rows that differ per pose. idle is a smirk, busy looks up and thinks, grumpy scowls.
const FACE: Record<PixelPose, Record<number, string>> = {
  idle: { 8: '..ogcggmmmgcgo..' },
  busy: {
    5: '..oggggggggggo..',
    6: '..ogppggggppgo..',
    7: '..ogeeggggeego..',
    8: '..ogcggmmggcgo..',
  },
  grumpy: { 5: '..ogmmmggmmmgo..', 8: '..ogrgmmmmgrgo..', 9: '...ogmggggmgo...' },
}

const blank = () => Array.from({ length: GRID }, () => '.'.repeat(GRID))
function stamp(layer: string[], cells: [number, number, string][]) {
  for (const [r, c, s] of cells) layer[r] = layer[r].slice(0, c) + s + layer[r].slice(c + s.length)
  return layer
}

const WINGS_UP = stamp(blank(), [
  [1, 1, 'ww'],
  [1, 13, 'ww'],
  [2, 0, 'www'],
  [2, 13, 'www'],
  [3, 0, 'www'],
  [3, 13, 'www'],
  [4, 0, 'ww'],
  [4, 14, 'ww'],
])
const WINGS_DOWN = stamp(blank(), [
  [7, 0, 'ww'],
  [7, 14, 'ww'],
  [8, 0, 'ww'],
  [8, 14, 'ww'],
  [9, 0, 'ww'],
  [9, 14, 'ww'],
  [10, 0, 'w'],
  [10, 15, 'w'],
])

export function bodyRows(pose: PixelPose): string[] {
  return BODY.map((row, i) => FACE[pose][i] ?? row)
}
export const wingRows = { up: WINGS_UP, down: WINGS_DOWN }

export interface Run {
  x: number
  y: number
  w: number
  /** The pixel's character, see the key above. */
  c: string
}

/** Merges neighbouring pixels of one colour in a row, so the SVG has far fewer rects. */
export function runs(rows: string[]): Run[] {
  const out: Run[] = []
  rows.forEach((row, y) => {
    let x = 0
    while (x < row.length) {
      const c = row[x]
      let w = 1
      while (x + w < row.length && row[x + w] === c) w++
      if (c !== '.') out.push({ x, y, w, c })
      x += w
    }
  })
  return out
}
