import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInstance } from 'i18next'
import { describe, expect, it } from 'vitest'
import { explainText, failKinds, readExplanation } from './failExplain'
import type { FailExplanation as ApiExplanation } from './api'

const here = path.dirname(fileURLToPath(import.meta.url))
const localesDir = path.join(here, '../i18n/locales')

const goSource = readFileSync(path.join(here, '../../../internal/failexplain/failexplain.go'), 'utf8')

describe('the kinds the UI knows', () => {
  it('are exactly the kinds the Go table can return', () => {
    const goKinds = [...goSource.matchAll(/^\t\w+\s+Kind = "(\w+)"$/gm)].map((m) => m[1])
    expect([...failKinds].sort()).toEqual(goKinds.sort())
  })

  it('have a summary, cause and step in every language', () => {
    for (const loc of readdirSync(localesDir)) {
      const res = JSON.parse(readFileSync(path.join(localesDir, loc, 'translation.json'), 'utf8'))
      for (const kind of failKinds) {
        for (const part of ['summary', 'cause', 'step']) {
          const text = res.failExplain?.[kind]?.[part]
          expect(typeof text === 'string' && text.trim() !== '', `${loc} ${kind}.${part}`).toBe(true)
          expect(text, `${loc} ${kind}.${part} has an em-dash`).not.toContain('\u2014')
        }
      }
    }
  })

  it('keep their placeholders in every language', () => {
    const en = JSON.parse(readFileSync(path.join(localesDir, 'en/translation.json'), 'utf8')).failExplain
    for (const loc of readdirSync(localesDir)) {
      const res = JSON.parse(readFileSync(path.join(localesDir, loc, 'translation.json'), 'utf8')).failExplain
      const slots = (s: string) => [...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort()
      for (const kind of failKinds) {
        for (const part of ['summary', 'cause', 'step']) {
          expect(slots(res[kind][part]), `${loc} ${kind}.${part}`).toEqual(slots(en[kind][part]))
        }
      }
      for (const key of ['retryTitle', 'appDetail', 'waitDetail', 'freeSpace']) {
        expect(slots(res[key]), `${loc} ${key}`).toEqual(slots(en[key]))
      }
    }
  })
})

describe('readExplanation', () => {
  const api = (over: Partial<ApiExplanation> = {}) =>
    ({ kind: 'offline', summary: 's', cause: 'c', nextStep: 'n', ...over }) as unknown as ApiExplanation

  it('is null for nothing and for a kind this build has no text for', () => {
    expect(readExplanation(null)).toBeNull()
    expect(readExplanation(undefined)).toBeNull()
    expect(readExplanation(api({ kind: 'from-the-future' as never }))).toBeNull()
  })

  it('keeps what the card needs and drops empty fields', () => {
    const x = readExplanation(
      api({ kind: 'diskFull' as never, action: 'openMaintenance' as never, retry: true, freeBytes: 5, command: '' })
    )
    expect(x).toMatchObject({ kind: 'diskFull', action: 'openMaintenance', retry: true, freeBytes: 5 })
    expect(x?.command).toBeUndefined()
  })
})

describe('explainText', () => {
  it('fills the name and tap into the sentences', async () => {
    const i18n = createInstance()
    const en = JSON.parse(readFileSync(path.join(localesDir, 'en/translation.json'), 'utf8'))
    await i18n.init({ lng: 'en', resources: { en: { translation: en } } })
    const t = i18n.t.bind(i18n)
    const tap = explainText(t, { kind: 'untrustedTap', summary: '', cause: '', nextStep: '', params: { tap: 'a/b' } })
    expect(tap.summary).toContain('a/b')
    const name = explainText(t, { kind: 'notFound', summary: '', cause: '', nextStep: '', params: { name: 'wget' } })
    expect(name.summary).toBe('Homebrew has nothing called wget.')
    expect(explainText(t, { kind: 'diskFull', summary: '', cause: '', nextStep: '' }).summary).toBe('The disk is full.')
  })
})
