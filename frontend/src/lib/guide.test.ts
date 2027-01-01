import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import en from '../i18n/locales/en/translation.json'
import { SETTINGS_TABS } from '../context/SettingsSignal'
import { guideEntries, guideEntry, guideLabelOf } from './guide'

// The drift test. internal/uimap/uimap.json is the one list of ids; the code puts them on elements.

const SRC = join(__dirname, '..')

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === 'test' ? [] : sourceFiles(path)
    return /\.tsx?$/.test(name) && !/\.(test|stories)\.tsx?$/.test(name) ? [path] : []
  })
}

const files = sourceFiles(SRC)
const text = files.map((f) => ({ f, t: readFileSync(f, 'utf8') }))

/** Ids written in the code: data-guide="x", guide="x", and the nav ids built from a template. */
function idsInCode(): Set<string> {
  const ids = new Set<string>()
  for (const { t } of text) {
    for (const m of t.matchAll(/(?:data-guide|\bguide)="([a-z0-9-]+)"/g)) ids.add(m[1])
  }
  return ids
}

function lookup(key: string): string | undefined {
  let node: unknown = en
  for (const part of key.split('.')) node = (node as Record<string, unknown> | undefined)?.[part]
  return typeof node === 'string' ? node : undefined
}

describe('the guide registry', () => {
  it('has unique, selector-safe ids', () => {
    const ids = guideEntries.map((e) => e.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  })

  it('describes every entry', () => {
    for (const e of guideEntries) {
      expect(e.label, e.id).not.toBe('')
      expect(e.does, e.id).not.toBe('')
      expect(e.view, e.id).toMatch(/^(shell|[a-z]+|dialog:[a-z-]+|panel:[a-z-]+)$/)
    }
  })

  it('keeps each label equal to the English text of its label key', () => {
    for (const e of guideEntries) {
      if (!e.labelKey) continue
      const english = lookup(e.labelKey)
      expect(english, `${e.id}: ${e.labelKey} is not in the English locale`).toBeDefined()
      expect(e.label, `${e.id}: label differs from ${e.labelKey}`).toBe(guideLabelOf(english as string))
    }
  })

  it('has an element in the code for every id', () => {
    const inCode = idsInCode()
    // The sidebar builds its ids from the view keys.
    const nav = text.find(({ f }) => f.endsWith('components/Sidebar.tsx'))?.t ?? ''
    expect(nav).toContain('data-guide={`nav-${item.key}`}')
    const views = [...nav.matchAll(/key: '([a-z]+)', labelKey: 'nav\.items\./g)].map((m) => m[1])
    for (const v of views) inCode.add(`nav-${v}`)
    // So do the Settings tabs.
    const settings = text.find(({ f }) => f.endsWith('views/Settings.tsx'))?.t ?? ''
    expect(settings).toContain('guide: `settings-tab-${id}`')
    for (const tab of SETTINGS_TABS) inCode.add(`settings-tab-${tab}`)
    const missing = guideEntries.map((e) => e.id).filter((id) => !inCode.has(id))
    expect(missing, 'registry ids with no data-guide in the code').toEqual([])
  })

  it('lists every id the code uses', () => {
    const known = new Set(guideEntries.map((e) => e.id))
    const unlisted = [...idsInCode()].filter((id) => !known.has(id))
    expect(unlisted, 'data-guide ids missing from internal/uimap/uimap.json').toEqual([])
  })

  it('puts every Settings entry on a tab, and only those', () => {
    for (const e of guideEntries) {
      if (e.view !== 'settings' || e.id === 'settings-tabs' || e.id === 'settings-search') {
        expect(e.tab, e.id).toBeUndefined()
      } else expect(SETTINGS_TABS, e.id).toContain(e.tab)
    }
  })

  it('has a nav entry for every sidebar view', async () => {
    const { navItems } = await import('../components/Sidebar')
    for (const item of navItems) {
      expect(guideEntry(`nav-${item.key}`), item.key).toBeDefined()
      expect(guideEntry(`nav-${item.key}`)?.labelKey).toBe(item.labelKey)
    }
  })

  it('gives every view and dialog file at least one guide id', () => {
    const required = [
      'views/Dashboard.tsx',
      'views/Installed.tsx',
      'views/Search.tsx',
      'views/Discover.tsx',
      'views/Collections.tsx',
      'views/Updates.tsx',
      'views/Applications.tsx',
      'views/Taps.tsx',
      'views/Services.tsx',
      'views/Adopt.tsx',
      'views/AppStore.tsx',
      'views/Security.tsx',
      'views/Maintenance.tsx',
      'views/History.tsx',
      'views/Settings.tsx',
      'components/PackageDetailModal.tsx',
      'components/UpgradePreview.tsx',
      'components/AssistantPanel.tsx',
      'components/Sidebar.tsx',
      'components/Toolbar.tsx',
      'components/JobConsole.tsx',
      'components/CommandPalette.tsx',
    ]
    for (const name of required) {
      const t = text.find(({ f }) => f.endsWith(name))?.t ?? ''
      expect(t, `${name} has no data-guide or guide id`).toMatch(/data-guide=|\bguide=/)
    }
  })

  it('has no control with a changing action label but no id in the views', () => {
    // A main button is a `btn-primary` or `btn-error` button in a view. Each needs an id, or an exemption
    // below with the reason. Rows of dynamic content and confirm dialogs are exempt.
    const exempt: Record<string, number> = {
      // Counts of main buttons in each file that deliberately have no id yet, by file.
    }
    for (const { f, t } of text) {
      if (!f.includes('/views/')) continue
      const buttons = [...t.matchAll(/<button\b[^>]*?>/gs)].map((m) => m[0])
      const main = buttons.filter((b) => /className="[^"]*btn-(primary|error)/.test(b) && !/data-guide=/.test(b))
      const allowed = exempt[f.split('/views/')[1]] ?? 0
      expect(
        main.length,
        `${f}: main buttons without an id: ${main.map((b) => b.slice(0, 60)).join(' | ')}`
      ).toBeLessThanOrEqual(allowed)
    }
  })
  it('puts every id in the view or dialog its entry names', () => {
    // A view's code is its file plus everything it imports from the project, so an id
    // that moved to another screen, or was entered under the wrong view, fails here.
    const byPath = new Map(text.map(({ f, t }) => [f, t]))
    const resolve = (from: string, spec: string): string | undefined => {
      const base = join(from, '..', spec)
      return [`${base}.tsx`, `${base}.ts`, join(base, 'index.tsx'), join(base, 'index.ts')].find((c) => byPath.has(c))
    }
    const reach = (entry: string): string => {
      const seen = new Set<string>()
      const walk = (f: string) => {
        if (seen.has(f) || !byPath.has(f)) return
        seen.add(f)
        for (const m of (byPath.get(f) as string).matchAll(/from '(\.[^']+)'/g)) {
          const next = resolve(f, m[1])
          if (next) walk(next)
        }
      }
      walk(join(SRC, entry))
      return [...seen].map((f) => byPath.get(f)).join('\n')
    }
    const entryOf: Record<string, string> = {
      'dialog:package': 'components/PackageDetailModal.tsx',
      'dialog:confirm': 'components/ConfirmBox.tsx',
      'dialog:upgrade-preview': 'components/UpgradePreview.tsx',
      'dialog:install-preview': 'components/InstallPreview.tsx',
      'panel:assistant': 'components/AssistantPanel.tsx',
      appstore: 'views/AppStore.tsx',
    }
    const wrong: string[] = []
    for (const e of guideEntries) {
      if (e.view === 'shell') continue
      const file = entryOf[e.view] ?? `views/${e.view[0].toUpperCase()}${e.view.slice(1)}.tsx`
      if (!existsSync(join(SRC, file))) {
        wrong.push(`${e.id}: no file ${file} for view ${e.view}`)
        continue
      }
      const code = reach(file)
      const idRe = new RegExp(`(?:data-guide|\\bguide)="${e.id}"`)
      const tab = e.id.startsWith('settings-tab-') && e.view === 'settings'
      if (!tab && !idRe.test(code)) wrong.push(`${e.id}: not in ${file} or what it imports`)
    }
    expect(wrong).toEqual([])
  })
})
