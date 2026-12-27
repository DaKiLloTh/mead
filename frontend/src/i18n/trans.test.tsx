// @vitest-environment happy-dom
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { createInstance } from 'i18next'
import { Trans } from 'react-i18next'
import { cleanup, render } from '@testing-library/preact'
import { afterEach, describe, expect, it } from 'vitest'

const localesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'locales')
const VOID = ['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']

function leaves(obj: unknown, prefix = ''): [string, string][] {
  if (typeof obj === 'string') return [[prefix, obj]]
  if (obj && typeof obj === 'object') {
    return Object.entries(obj).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k))
  }
  return []
}

afterEach(cleanup)

describe.each(readdirSync(localesDir))('Trans tags in %s', (code) => {
  const resource = JSON.parse(readFileSync(path.join(localesDir, code, 'translation.json'), 'utf-8'))
  const tagged = leaves(resource).filter(([, v]) => /<[a-z][a-z0-9]*>/.test(v))

  it('never uses a void element name as a tag', () => {
    const bad = tagged.filter(([, v]) => [...v.matchAll(/<([a-z][a-z0-9]*)>/g)].some((m) => VOID.includes(m[1])))
    expect(bad.map(([k]) => k)).toEqual([])
  })

  it('renders the text inside every tag', () => {
    const i18n = createInstance()
    void i18n.init({
      lng: code,
      resources: { [code]: { translation: resource } },
      interpolation: { escapeValue: false },
    })
    for (const [key, value] of tagged) {
      const names = [...new Set([...value.matchAll(/<([a-z][a-z0-9]*)>/g)].map((m) => m[1]))]
      const components = Object.fromEntries(names.map((n) => [n, <a href="https://example.com" />]))
      const { container } = render(
        <Trans i18n={i18n} i18nKey={key} values={{ path: 'p' }} components={components as never} />
      )
      const anchors = [...container.querySelectorAll('a')]
      expect(anchors.length, key).toBeGreaterThan(0)
      for (const a of anchors) expect(a.textContent?.trim(), key).not.toBe('')
      cleanup()
    }
  })
})
