import { describe, expect, it } from 'vitest'
import { monogramFor } from './monogram'

describe('monogramFor', () => {
  it('is deterministic for the same name', () => {
    expect(monogramFor('firefox')).toEqual(monogramFor('firefox'))
    expect(monogramFor('google-chrome')).toEqual(monogramFor('google-chrome'))
  })

  it('uppercases the first letter of the name', () => {
    expect(monogramFor('firefox').letter).toBe('F')
    expect(monogramFor('Visual Studio Code').letter).toBe('V')
  })

  it('is case-insensitive for color assignment (same color regardless of case)', () => {
    expect(monogramFor('Firefox').bg).toBe(monogramFor('firefox').bg)
    expect(monogramFor('FIREFOX').bg).toBe(monogramFor('firefox').bg)
  })

  it('produces more than one distinct color across a handful of different names', () => {
    const names = ['firefox', 'wget', 'git', 'docker', 'node', 'python', 'rust', 'go', 'zsh', 'htop']
    const colors = new Set(names.map((n) => monogramFor(n).bg))
    expect(colors.size).toBeGreaterThan(1)
  })

  it('always returns a bg/fg pair from the fixed palette', () => {
    const { bg, fg } = monogramFor('some-random-package-name')
    expect(bg).toMatch(/^#[0-9a-f]{6}$/)
    expect(fg).toMatch(/^#[0-9a-f]{6}$/)
  })

  it('falls back to a placeholder letter for an empty or whitespace-only name', () => {
    expect(monogramFor('').letter).toBe('?')
    expect(monogramFor('   ').letter).toBe('?')
  })

  it('keeps the letter readable: every tile reaches 4.5:1 contrast', () => {
    const lin = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16)))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const seen = new Set<string>()
    for (let i = 0; i < 400; i++) {
      const { bg, fg } = monogramFor(`package-${i}`)
      seen.add(bg)
      const [hi, lo] = [lum(bg), lum(fg)].sort((a, b) => b - a)
      expect((hi + 0.05) / (lo + 0.05)).toBeGreaterThanOrEqual(4.5)
    }
    expect(seen.size).toBe(10)
  })
})
