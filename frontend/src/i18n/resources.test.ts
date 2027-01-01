import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { createInstance, type i18n as I18nInstance } from 'i18next'
import { beforeAll, describe, expect, it } from 'vitest'
import en from './locales/en/translation.json'

const enPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'locales/en/translation.json')

/**
 * Minimal duplicate-object-key detector for the resource file's actual
 * shape: a plain nested-object tree of string leaves, no arrays. `JSON.parse`
 * silently keeps only the *last* occurrence of a duplicate key, so it can't
 * catch a copy/paste mistake that redefines a key -- this walks the raw
 * text instead, tracking string/escape state so braces and colons that
 * appear inside string values (e.g. the literal "{{count}}" interpolation
 * markers) aren't mistaken for structural JSON.
 */
function findDuplicateKeys(text: string): string[] {
  const duplicates: string[] = []
  const seenStack: Set<string>[] = []
  let expectingKey = false
  let i = 0
  const n = text.length

  function readString(): string {
    let result = ''
    i++ // opening quote
    while (i < n) {
      const c = text[i]
      if (c === '\\') {
        result += text.slice(i, i + 2)
        i += 2
        continue
      }
      if (c === '"') {
        i++
        return result
      }
      result += c
      i++
    }
    return result
  }

  while (i < n) {
    const c = text[i]
    if (c === '"') {
      const str = readString()
      let j = i
      while (j < n && /\s/.test(text[j])) j++
      const isKey = expectingKey && seenStack.length > 0 && text[j] === ':'
      if (isKey) {
        const seen = seenStack[seenStack.length - 1]
        if (seen.has(str)) duplicates.push(str)
        else seen.add(str)
        expectingKey = false
      }
      continue
    }
    if (c === '{') {
      seenStack.push(new Set())
      expectingKey = true
      i++
      continue
    }
    if (c === '}') {
      seenStack.pop()
      expectingKey = false
      i++
      continue
    }
    if (c === ',') {
      if (seenStack.length > 0) expectingKey = true
      i++
      continue
    }
    if (c === ':') {
      expectingKey = false
      i++
      continue
    }
    i++
  }
  return duplicates
}

/** Recursively collects every leaf value's dotted key path and its value. */
function collectLeaves(obj: unknown, prefix = ''): [string, unknown][] {
  if (obj === null || typeof obj !== 'object') return [[prefix, obj]]
  return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) =>
    collectLeaves(v, prefix ? `${prefix}.${k}` : k)
  )
}

describe('duplicate-key detector self-test', () => {
  it('finds a duplicate key at the same nesting level', () => {
    const text = '{"a": {"b": 1, "b": 2}}'
    expect(findDuplicateKeys(text)).toEqual(['b'])
  })

  it('does not flag the same key name reused at different nesting levels', () => {
    const text = '{"a": {"name": 1}, "b": {"name": 2}}'
    expect(findDuplicateKeys(text)).toEqual([])
  })

  it('is not confused by braces/colons embedded inside string values', () => {
    const text = '{"a": "Scanned {{count}} formulae: {{other}}", "a2": "fine"}'
    expect(findDuplicateKeys(text)).toEqual([])
  })
})

describe('en translation resource file', () => {
  const raw = readFileSync(enPath, 'utf-8')

  it('is valid, parseable JSON', () => {
    expect(() => JSON.parse(raw)).not.toThrow()
  })

  it('has no duplicate keys anywhere in the tree', () => {
    expect(findDuplicateKeys(raw)).toEqual([])
  })

  it('has no empty-string leaf values', () => {
    const empties = collectLeaves(en)
      .filter(([, v]) => typeof v === 'string' && v.trim() === '')
      .map(([k]) => k)
    expect(empties).toEqual([])
  })

  it('has only string leaves (no stray numbers/booleans/nulls/arrays)', () => {
    const nonStrings = collectLeaves(en)
      .filter(([, v]) => typeof v !== 'string')
      .map(([k]) => k)
    expect(nonStrings).toEqual([])
  })

  it('includes every top-level view/component namespace the app uses', () => {
    const expectedNamespaces = [
      'common',
      'codeBox',
      'menu',
      'nav',
      'app',
      'dashboard',
      'installed',
      'search',
      'discover',
      'collections',
      'updates',
      'applications',
      'taps',
      'services',
      'adopt',
      'appstore',
      'security',
      'maintenance',
      'history',
      'settings',
      'packageDetail',
      'jobConsole',
      'confirmDialog',
      'commandPalette',
      'doctor',
      'diagnostics',
      'renamed',
      'keptBrewfile',
      'releaseNotes',
      'assistant',
      'deprecation',
      'moveMac',
      'armMove',
      'versionSync',
      'outlook',
      'setup',
      'snapshots',
      'cleanupSuggestions',
      'installPreview',
      'installOptions',
      'tryTool',
      'projectSetup',
      'toasts',
      'failExplain',
      'jobProgress',
      'runningApps',
      'duplicates',
    ]
    expect(Object.keys(en).sort()).toEqual(expectedNamespaces.sort())
  })
})

// Every other locale under locales/, discovered from disk rather than
// hardcoded, so a new language directory gets this coverage automatically
// without anyone remembering to update this file.
const localesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'locales')
const otherLocaleCodes = readdirSync(localesDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && entry.name !== 'en')
  .map((entry) => entry.name)
  .sort()
// i18next plural suffixes (CLDR categories). Languages differ in which they
// need: Japanese only _other, Russian _one/_few/_many/_other. Keys that
// differ only by these count as the same key when comparing against en.
const PLURAL_SUFFIX = /_(zero|one|two|few|many|other)$/
const enPluralBases = new Set(
  collectLeaves(en)
    .map(([k]) => k)
    .filter((k) => k.endsWith('_other'))
    .map((k) => k.replace(PLURAL_SUFFIX, ''))
)
function pluralBase(key: string): string {
  const base = key.replace(PLURAL_SUFFIX, '')
  return base !== key && enPluralBases.has(base) ? `${base}_#plural` : key
}

const enLeafKeys = collectLeaves(en)
  .map(([k]) => k)
  .sort()

describe.each(otherLocaleCodes)('%s translation resource file', (code) => {
  const raw = readFileSync(path.join(localesDir, code, 'translation.json'), 'utf-8')

  it('is valid, parseable JSON', () => {
    expect(() => JSON.parse(raw)).not.toThrow()
  })

  it('has no duplicate keys anywhere in the tree', () => {
    expect(findDuplicateKeys(raw)).toEqual([])
  })

  it('has no empty-string leaf values', () => {
    const empties = collectLeaves(JSON.parse(raw))
      .filter(([, v]) => typeof v === 'string' && v.trim() === '')
      .map(([k]) => k)
    expect(empties).toEqual([])
  })

  it('has only string leaves (no stray numbers/booleans/nulls/arrays)', () => {
    const nonStrings = collectLeaves(JSON.parse(raw))
      .filter(([, v]) => typeof v !== 'string')
      .map(([k]) => k)
    expect(nonStrings).toEqual([])
  })

  it('has exactly the same set of leaf keys as en -- nothing missing, nothing orphaned', () => {
    const localeLeafKeys = collectLeaves(JSON.parse(raw)).map(([k]) => k)
    const normalized = [...new Set(localeLeafKeys.map(pluralBase))].sort()
    expect(normalized).toEqual([...new Set(enLeafKeys.map(pluralBase))].sort())
  })

  it('has an _other form for every plural key, the one i18next falls back to', () => {
    const localeLeafKeys = new Set(collectLeaves(JSON.parse(raw)).map(([k]) => k))
    const missing = enLeafKeys.filter((k) => k.endsWith('_other')).filter((k) => !localeLeafKeys.has(k))
    expect(missing).toEqual([])
  })

  it('has every plural form the language uses for whole numbers up to 100', () => {
    const rules = new Intl.PluralRules(code)
    const forms = new Set(Array.from({ length: 101 }, (_, n) => rules.select(n)))
    const keys = new Set(collectLeaves(JSON.parse(raw)).map(([k]) => k))
    const missing = [...enPluralBases].flatMap((base) =>
      [...forms].map((form) => `${base}_${form}`).filter((key) => !keys.has(key))
    )
    expect(missing).toEqual([])
  })

  it("every interpolation placeholder used in a matching en value also appears in this locale's value", () => {
    const enByKey = new Map(collectLeaves(en))
    const localeByKey = new Map(collectLeaves(JSON.parse(raw)))
    const placeholderRe = /\{\{\s*(\w+)\s*\}\}/g
    const mismatches: string[] = []
    for (const [key, enValue] of enByKey) {
      if (typeof enValue !== 'string') continue
      const enPlaceholders = new Set([...enValue.matchAll(placeholderRe)].map((m) => m[1]))
      if (enPlaceholders.size === 0) continue
      const localeValue = localeByKey.get(key)
      // A language with no singular form (Japanese, Chinese, ...) may drop
      // _one keys; i18next uses _other for every count there.
      if (localeValue === undefined && pluralBase(key) !== key) continue
      const localePlaceholders = new Set(
        typeof localeValue === 'string' ? [...localeValue.matchAll(placeholderRe)].map((m) => m[1]) : []
      )
      for (const p of enPlaceholders) {
        if (!localePlaceholders.has(p)) mismatches.push(`${key}: missing {{${p}}}`)
      }
    }
    expect(mismatches).toEqual([])
  })

  it("keeps en's placeholders in extra plural forms (_few, _many, ...)", () => {
    const enByKey = new Map(collectLeaves(en))
    const placeholderRe = /\{\{\s*(\w+)\s*\}\}/g
    const mismatches: string[] = []
    for (const [key, value] of collectLeaves(JSON.parse(raw))) {
      if (enByKey.has(key) || pluralBase(key) === key || typeof value !== 'string') continue
      const enOther = enByKey.get(key.replace(PLURAL_SUFFIX, '_other'))
      if (typeof enOther !== 'string') continue
      const have = new Set([...value.matchAll(placeholderRe)].map((m) => m[1]))
      for (const m of enOther.matchAll(placeholderRe)) {
        if (!have.has(m[1])) mismatches.push(`${key}: missing {{${m[1]}}}`)
      }
    }
    expect(mismatches).toEqual([])
  })
})

it('uses the right Polish plural for each count', async () => {
  const pl = JSON.parse(readFileSync(path.join(localesDir, 'pl/translation.json'), 'utf-8'))
  const instance = createInstance()
  await instance.init({ lng: 'pl', resources: { pl: { translation: pl } } })
  const text = (count: number) => instance.t('updates.subtitleCanUpgrade', { count })
  expect([1, 2, 5, 12, 22, 25].map(text)).toEqual([
    '1 pakiet do uaktualnienia',
    '2 pakiety do uaktualnienia',
    '5 pakietów do uaktualnienia',
    '12 pakietów do uaktualnienia',
    '22 pakiety do uaktualnienia',
    '25 pakietów do uaktualnienia',
  ])
})

describe('t() resolution against the en resource', () => {
  let instance: I18nInstance

  beforeAll(async () => {
    instance = createInstance()
    await instance.init({
      lng: 'en',
      fallbackLng: 'en',
      resources: { en: { translation: en } },
      interpolation: { escapeValue: false },
    })
  })

  it('resolves a plain key', () => {
    expect(instance.t('installed.title')).toBe('Installed')
  })

  it('resolves a nested key', () => {
    expect(instance.t('nav.items.appstore')).toBe('App Store')
  })

  it('interpolates a variable', () => {
    expect(instance.t('packageDetail.removeTagAriaLabel', { tag: 'cli-tools' })).toBe('Remove tag cli-tools')
  })

  it('interpolates multiple variables', () => {
    expect(instance.t('security.scanSummary', { count: 42, affectedCount: 3 })).toBe(
      'Scanned 42 formulae, 3 with open vulnerabilities'
    )
  })

  it('pluralizes singular vs. plural counts', () => {
    expect(instance.t('installed.subtitleCount', { count: 1 })).toBe('1 package installed')
    expect(instance.t('installed.subtitleCount', { count: 5 })).toBe('5 packages installed')
    expect(instance.t('updates.subtitleCanUpgrade', { count: 1 })).toBe('1 package can be upgraded')
    expect(instance.t('updates.subtitleCanUpgrade', { count: 0 })).toBe('0 packages can be upgraded')
  })

  it('falls back to the key itself for a missing translation, never throwing', () => {
    expect(() => instance.t('nonexistent.key.path')).not.toThrow()
  })
})

// Strings are rendered as plain text, so Markdown code spans show their
// backticks literally. Mark code with <path>...</path> and render it with
// <Trans> instead.
describe.each(['en', ...otherLocaleCodes])('%s strings', (code) => {
  const resource = JSON.parse(readFileSync(path.join(localesDir, code, 'translation.json'), 'utf-8'))

  it('contain no Markdown backticks', () => {
    const withBackticks = collectLeaves(resource).filter(([, v]) => typeof v === 'string' && v.includes('`'))
    expect(withBackticks).toEqual([])
  })
})

describe('collection text', () => {
  it('has a name and description in every locale for each curated collection', () => {
    const keys = ['webDev', 'devops', 'dataScience', 'systemsRust', 'databases']
    for (const dir of readdirSync(path.dirname(enPath).replace(/\/en$/, ''))) {
      const tr = JSON.parse(readFileSync(path.join(path.dirname(enPath), '..', dir, 'translation.json'), 'utf8'))
      for (const k of keys) {
        expect(tr.collections.items[k]?.name, `${dir} ${k} name`).toBeTruthy()
        expect(tr.collections.items[k]?.description, `${dir} ${k} description`).toBeTruthy()
      }
    }
  })
})

describe('Russian navigation labels', () => {
  it('gives Discover a name of its own, apart from the Dashboard', () => {
    const ru = JSON.parse(readFileSync(path.join(path.dirname(enPath), '../ru/translation.json'), 'utf8'))
    expect(ru.nav.items.discover).not.toBe(ru.nav.items.dashboard)
    expect(ru.app.viewTitles.discover).not.toBe(ru.app.viewTitles.dashboard)
    expect(ru.discover.title).not.toBe(ru.dashboard.title)
    expect(ru.discover.title).toBe(ru.nav.items.discover)
  })
})

describe('copy style', () => {
  it('has no em-dash in any locale', () => {
    const dir = path.join(path.dirname(enPath), '..')
    for (const locale of readdirSync(dir)) {
      const text = readFileSync(path.join(dir, locale, 'translation.json'), 'utf8')
      expect(text.includes('\u2014'), `${locale} has an em-dash`).toBe(false)
    }
  })
})
