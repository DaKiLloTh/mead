import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Parses src/style.css and checks every documented colour pair in both themes:
// text at 4.5:1 (WCAG 1.4.3), UI parts at 3:1 (WCAG 1.4.11). The pairs are the
// ones listed in docs/design-language.md.
const css = readFileSync(resolve(__dirname, '../style.css'), 'utf8')

function block(start: RegExp): string {
  const m = start.exec(css)
  if (!m) throw new Error(`block not found: ${start}`)
  let depth = 0
  for (let i = css.indexOf('{', m.index); i < css.length; i++) {
    if (css[i] === '{') depth++
    if (css[i] === '}' && --depth === 0) return css.slice(css.indexOf('{', m.index) + 1, i)
  }
  throw new Error('unbalanced block')
}

function decls(body: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;{}]+);/g)) out[m[1]] = m[2].trim()
  return out
}

function theme(name: string): Record<string, string> {
  const re = new RegExp(`@plugin "daisyui/theme" \\{\\s*name: '${name}'`)
  return decls(block(re))
}

const rootLight = decls(block(/^:root \{/m))
const rootDark = decls(block(/@media \(prefers-color-scheme: dark\) \{\s*:root/))

function tokens(mode: 'light' | 'dark'): Record<string, string> {
  const raw = {
    ...theme(mode),
    ...rootLight,
    ...(mode === 'dark' ? rootDark : {}),
  }
  const resolveVar = (v: string, depth = 0): string => {
    const m = /^var\((--[\w-]+)\)$/.exec(v)
    return m && depth < 5 ? resolveVar(raw[m[1]], depth + 1) : v
  }
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, resolveVar(v)]))
}

function lum(hex: string): number {
  const n = parseInt(hex.slice(1), 16)
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
}
function ratio(a: string, b: string): number {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

// [foreground token, background token, minimum ratio]
const surfaces = ['--color-base-100', '--color-base-200', '--surface-hi', '--sidebar']
const pairs: [string, string, number][] = [
  ...surfaces.map((s): [string, string, number] => ['--color-base-content', s, 4.5]),
  ...surfaces.map((s): [string, string, number] => ['--text-muted', s, 4.5]),
  ...surfaces.map((s): [string, string, number] => ['--text-primary', s, 4.5]),
  ...['--color-base-100', '--color-base-200', '--surface-hi'].flatMap((s): [string, string, number][] => [
    ['--text-secondary', s, 4.5],
    ['--text-success', s, 4.5],
    ['--text-error', s, 4.5],
    ['--text-accent', s, 4.5],
    ['--text-info', s, 4.5],
    ['--text-berry', s, 4.5],
    ['--ctl', s, 3],
    ['--field-border', s, 3],
    ['--checked-border', s, 3],
    ['--focus-ring', s, 3],
  ]),
  // Badges and soft alerts: the text-safe tone on its own tinted fill.
  ...['primary', 'secondary', 'success', 'error', 'info', 'berry'].map((h): [string, string, number] => [
    `--text-${h}`,
    `--tint-${h}`,
    4.5,
  ]),
  ['--color-base-content', '--tint-primary', 4.5],
  ['--on-honey', '--honey-top', 4.5],
  ['--on-honey', '--honey-bottom', 4.5],
  ['--nav-active-text', '--nav-active-bg', 4.5],
  ['--color-base-content', '--warn-bg', 4.5],
  ['--text-primary', '--warn-bg', 4.5],
  ['--color-error-content', '--color-error', 4.5],
  ['--color-primary-content', '--color-primary', 4.5],
  ['--color-secondary-content', '--color-secondary', 4.5],
  ['--color-accent-content', '--color-accent', 4.5],
  ['--color-neutral-content', '--color-neutral', 4.5],
  ['--color-success-content', '--color-success', 4.5],
  ['--color-warning-content', '--color-warning', 4.5],
  ['--color-info-content', '--color-info', 4.5],
  ['--console-fg', '--console-bg', 4.5],
  ['--console-error', '--console-bg', 4.5],
  ['--console-warning', '--console-bg', 4.5],
  // The active nav tint against the sidebar it sits on: the label carries the
  // state, the tint only needs to be present, so no ratio is asserted here.
]

describe.each(['light', 'dark'] as const)('%s theme contrast', (mode) => {
  const t = tokens(mode)
  it.each(pairs)('%s on %s needs %d:1', (fg, bg, min) => {
    expect(t[fg], `${fg} defined`).toMatch(/^#[0-9a-f]{6}$/i)
    expect(t[bg], `${bg} defined`).toMatch(/^#[0-9a-f]{6}$/i)
    expect(ratio(t[fg], t[bg])).toBeGreaterThanOrEqual(min)
  })
})
