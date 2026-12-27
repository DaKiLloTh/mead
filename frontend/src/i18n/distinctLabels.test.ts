import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'locales')
const locales = readdirSync(dir)
const load = (l: string) => JSON.parse(readFileSync(path.join(dir, l, 'translation.json'), 'utf8'))

/** Labels with the count placeholder removed, lower-cased. */
const norm = (s: string) =>
  s
    .replace(/\s*\(?\{\{\w+\}\}\)?/g, '')
    .trim()
    .toLowerCase()

/** Keys shown side by side in one view: the nav items, and each view's tab and column header keys. */
function groups(d: Record<string, any>): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = { nav: { ...d.nav.items } }
  for (const [section, obj] of Object.entries<any>(d)) {
    if (typeof obj !== 'object') continue
    const shown = Object.entries(obj).filter(([k, v]) => typeof v === 'string' && /^(tab|col)[A-Z]/.test(k))
    if (shown.length) out[`${section} tabs and columns`] = Object.fromEntries(shown) as Record<string, string>
  }
  return out
}

describe('labels shown together stay distinct', () => {
  for (const locale of locales) {
    it(locale, () => {
      const clashes: string[] = []
      for (const [group, labels] of Object.entries(groups(load(locale)))) {
        const seen = new Map<string, string>()
        for (const [key, text] of Object.entries(labels)) {
          const n = norm(text)
          const other = seen.get(n)
          if (other) clashes.push(`${group}: ${other} and ${key} are both "${text}"`)
          else seen.set(n, key)
        }
      }
      expect(clashes).toEqual([])
    })
  }
})
