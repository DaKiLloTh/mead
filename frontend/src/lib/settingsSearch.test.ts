import { describe, expect, it } from 'vitest'
import en from '../i18n/locales/en/translation.json'
import fr from '../i18n/locales/fr/translation.json'
import { guideEntry } from './guide'
import { fold, searchSettings, SETTINGS_INDEX } from './settingsSearch'

const translator = (locale: typeof en) =>
  ((key: string, o?: { name?: string }) => {
    let node: unknown = locale
    for (const part of key.split('.')) node = (node as Record<string, unknown> | undefined)?.[part]
    return typeof node === 'string' ? node.replaceAll('{{name}}', o?.name ?? '') : key
  }) as never

const all = () => true
const ids = (q: string, locale = en, present: (id: string) => boolean = all) =>
  searchSettings(q, translator(locale), present).map((m) => m.id)

describe('searchSettings', () => {
  it('names only settings that exist, with words that are in the English text', () => {
    for (const [id, ...keys] of SETTINGS_INDEX) {
      expect(guideEntry(id)?.tab, id).toBeDefined()
      for (const key of keys) expect(Object.keys(en.settings), `${id}: ${key}`).toContain(key)
    }
  })

  it('finds by title first, then by the rest of its words', () => {
    expect(ids('proxy')[0]).toBe('settings-mirrors')
    expect(ids('token')[0]).toBe('settings-github-token')
    expect(ids('quit running apps')).toEqual(['settings-homebrew'])
    expect(ids('house')[0]).toBe('settings-house-rules')
  })

  it('needs every word, ignores case and accents, and finds a tab by name', () => {
    expect(ids('PROXY zzz')).toEqual([])
    expect(ids('   ')).toEqual([])
    expect(fold('Réglages')).toBe('reglages')
    expect(ids('donnees', fr)).toContain('settings-data')
    expect(ids('privacy')).toEqual(expect.arrayContaining(['settings-discover', 'settings-assistants']))
  })

  it('leaves out what is not on screen', () => {
    expect(ids('menu bar', en, (id) => id !== 'settings-menu-bar')).not.toContain('settings-menu-bar')
  })
})
