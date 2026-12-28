import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// The icons are generated from the pixel art in pixelBee.ts by scripts/icons/build.mjs. This rebuilds every
// one in memory and compares the pixels (not the PNG bytes, which depend on the zlib version) with the files in the repo,
// so the art and the exported icons can't drift apart. Fix a failure with `npm run icons`.
const root = fileURLToPath(new URL('../../../', import.meta.url))
const script = `${root}scripts/icons/build.mjs`

describe('exported icons', async () => {
  const build = (await import(/* @vite-ignore */ script)) as {
    allFiles: () => Record<string, Buffer>
    pixelHashes: (path: string, bytes: Buffer) => string[]
    renderAppIcon: (size: number) => { width: number; height: number; pixels: Uint8Array }
    renderMenuBar: (rows: string[], scale: number) => { width: number; height: number; pixels: Uint8Array }
  }
  const files = build.allFiles()

  it.each(Object.keys(files))('%s matches the art', (path) => {
    expect(build.pixelHashes(path, readFileSync(root + path))).toEqual(build.pixelHashes(path, files[path]))
  })

  it('holds every size macOS asks for', () => {
    const icns = build.pixelHashes('x.icns', files['build/icons.icns']).map((l) => l.split(' ')[1].split(':')[0])
    expect(new Set(icns)).toEqual(new Set(['16x16', '32x32', '64x64', '128x128', '256x256', '512x512', '1024x1024']))
  })

  it('draws the art in whole-pixel squares: every run of ink in the 1024 icon is a multiple of the scale', () => {
    const { width, height, pixels } = build.renderAppIcon(1024)
    const scale = Math.floor((Math.round((1024 * 824) / 1024) * 0.86) / 23)
    const ink = (x: number, y: number) => {
      const i = (y * width + x) * 4
      return pixels[i] === 0x2a && pixels[i + 1] === 0x1a && pixels[i + 2] === 0x06 && pixels[i + 3] === 255
    }
    let inkPixels = 0
    for (let y = 0; y < height; y++) {
      let run = 0
      for (let x = 0; x <= width; x++) {
        if (x < width && ink(x, y)) {
          run++
          inkPixels++
        } else if (run) {
          expect(run % scale).toBe(0)
          run = 0
        }
      }
    }
    expect(inkPixels).toBeGreaterThan(10000)
  })

  it('the menu bar mug is a template image: black with alpha only', () => {
    for (const path of Object.keys(files).filter((p) => p.includes('menubaricon'))) {
      const { pixels } = build.renderMenuBar(['x'], 2)
      expect(pixels.length).toBeGreaterThan(0)
      const png = readFileSync(root + path)
      expect(png.readUInt32BE(16)).toBe(png.readUInt32BE(20))
      expect([22, 44]).toContain(png.readUInt32BE(16))
    }
    const { pixels } = build.renderMenuBar(['xx', 'x.'], 4)
    for (let i = 0; i < pixels.length; i += 4) expect([pixels[i], pixels[i + 1], pixels[i + 2]]).toEqual([0, 0, 0])
  })
})
