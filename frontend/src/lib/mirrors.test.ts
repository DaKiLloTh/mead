import { describe, expect, it } from 'vitest'
import { MIRROR_FIELDS, MIRROR_PRESETS, matchPreset, mirrorError, proxyError } from './mirrors'

describe('mirror presets', () => {
  it('only use https and fill every field', () => {
    for (const p of MIRROR_PRESETS) {
      for (const f of MIRROR_FIELDS) {
        expect(p.values[f].startsWith('https://')).toBe(true)
        expect(mirrorError(p.values[f])).toBe(false)
      }
    }
  })
  it('are found again from their values', () => {
    const ustc = MIRROR_PRESETS[1]
    expect(matchPreset({ ...ustc.values })?.id).toBe('ustc')
    expect(matchPreset({ ...ustc.values, HOMEBREW_API_DOMAIN: 'https://other.example' })).toBeUndefined()
    expect(matchPreset({})).toBeUndefined()
  })
})

describe('validation', () => {
  it('accepts empty and https mirrors', () => {
    expect(mirrorError('')).toBe(false)
    expect(mirrorError('https://mirror.example/bottles')).toBe(false)
  })
  it('refuses http, bare hosts and shell characters in mirrors', () => {
    for (const v of [
      'http://m.example',
      'm.example',
      'https://',
      'https://m.example/$(x)',
      'https://m.example/a b',
      'https://m.example/?a=1',
    ]) {
      expect(mirrorError(v)).toBe(true)
    }
  })
  it('accepts http, https and socks5 proxies only', () => {
    for (const v of [
      '',
      'http://127.0.0.1:7890',
      'https://p.example',
      'socks5://127.0.0.1:1080',
      'socks5h://p.example:1080',
    ]) {
      expect(proxyError(v)).toBe(false)
    }
    for (const v of ['127.0.0.1:7890', 'ftp://p.example', 'http://', 'http://p;x']) expect(proxyError(v)).toBe(true)
  })
})
