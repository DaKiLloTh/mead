import { describe, expect, it } from 'vitest'
import { nativeLanguageName, resources, supportedLngs } from './index'

describe('locale discovery', () => {
  it('finds every locales/<code>/translation.json, sorted', () => {
    expect(supportedLngs).toContain('en')
    expect(supportedLngs).toContain('de')
    expect([...supportedLngs]).toEqual([...supportedLngs].sort())
  })

  it('loads each file as that language’s translation resource', () => {
    expect(resources.en.translation).toHaveProperty('common')
    expect(resources.de.translation).toHaveProperty('common')
  })
})

describe('nativeLanguageName', () => {
  it('names a language in that language', () => {
    expect(nativeLanguageName('de')).toBe('Deutsch')
    expect(nativeLanguageName('ja')).toBe('日本語')
    expect(nativeLanguageName('fr')).toBe('Français')
  })

  it('falls back to the code when it isn’t a valid language tag', () => {
    expect(nativeLanguageName('not a tag')).toBe('not a tag')
  })
})
