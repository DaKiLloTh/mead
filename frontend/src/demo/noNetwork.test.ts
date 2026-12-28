import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { build } from 'vite'

// The demo is shown on a web page and must not talk to anything. This builds it and reads what came
// out: no Wails transport, no way to make a request, and nothing loaded from anywhere but its own files.

const out = mkdtempSync(path.join(os.tmpdir(), 'mead-demo-'))
const files: Record<string, string> = {}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]
  )
}

beforeAll(async () => {
  await build({
    configFile: path.resolve(__dirname, '../../vite.demo.config.ts'),
    logLevel: 'silent',
    build: { outDir: out, emptyOutDir: true },
  })
  for (const file of walk(out)) {
    if (/\.(js|css|html)$/.test(file)) files[path.relative(out, file)] = readFileSync(file, 'utf8')
  }
}, 120_000)

afterAll(() => rmSync(out, { recursive: true, force: true }))

const code = () => Object.entries(files).filter(([f]) => f.endsWith('.js'))

describe('the demo bundle', () => {
  it('is an index.html that holds the app window, app.html, with its scripts and styles', () => {
    expect(Object.keys(files)).toContain('index.html')
    expect(Object.keys(files)).toContain('app.html')
    expect(files['index.html']).toContain('./app.html')
    expect(code().length).toBeGreaterThan(0)
  })

  it('has none of the Wails runtime transport', () => {
    for (const [file, text] of code()) {
      expect(text, file).not.toMatch(/x-wails|\/wails\/(runtime|stream|custom)|_wails/)
    }
  })

  it.each([
    ['fetch', /\bfetch\s*\(/],
    ['XMLHttpRequest', /XMLHttpRequest/],
    ['WebSocket', /WebSocket/],
    ['EventSource', /EventSource/],
    ['sendBeacon', /sendBeacon/],
    ['a worker', /new\s+(Shared)?Worker\s*\(/],
    ['a service worker', /serviceWorker/],
    ['importScripts', /importScripts/],
  ])('cannot make a request with %s', (_name, pattern) => {
    for (const [file, text] of code()) expect(text, file).not.toMatch(pattern)
  })

  it('loads only its own files', () => {
    const remote = /(?:src|href)=["']?(?:https?:)?\/\//
    const remoteUrl = /url\(\s*["']?(?:https?:)?\/\//
    const remoteImport = /import\(\s*["'`](?:https?:)?\/\//
    for (const [file, text] of Object.entries(files)) {
      if (file.endsWith('.html')) expect(text, file).not.toMatch(remote)
      if (file.endsWith('.css')) expect(text, file).not.toMatch(remoteUrl)
      if (file.endsWith('.js')) expect(text, file).not.toMatch(remoteImport)
    }
  })

  it('uses relative paths so it works from any folder of the site', () => {
    for (const name of ['index.html', 'app.html']) {
      for (const ref of files[name].matchAll(/(?:src|href)="([^"]+)"/g)) expect(ref[1], name).toMatch(/^\.\//)
    }
  })

  it('is English only', () => {
    expect(code().some(([, text]) => text.includes('Ändern') || text.includes('Aktualisieren'))).toBe(false)
  })
})
