import { describe, expect, it } from 'vitest'
import { filterByKind, formatInstalls, popularityKey, sortByPopularity } from './discover'

const r = (name: string, isCask = false) => ({ name, isCask })

describe('sortByPopularity', () => {
  it('puts the most installed first and keeps unknown ones last in order', () => {
    const sorted = sortByPopularity([r('x'), r('a'), r('firefox', true), r('y'), r('b')], {
      'formula:a': 10,
      'formula:b': 500,
      'cask:firefox': 100,
    })
    expect(sorted.map((s) => s.name)).toEqual(['b', 'firefox', 'a', 'x', 'y'])
  })

  it('treats a formula and a cask of the same name separately', () => {
    expect(popularityKey(r('docker'))).toBe('formula:docker')
    expect(popularityKey(r('docker', true))).toBe('cask:docker')
    const sorted = sortByPopularity([r('docker'), r('docker', true)], { 'cask:docker': 5 })
    expect(sorted[0].isCask).toBe(true)
  })

  it('does not change the input', () => {
    const input = [r('a'), r('b')]
    sortByPopularity(input, { 'formula:b': 1 })
    expect(input.map((x) => x.name)).toEqual(['a', 'b'])
  })
})

describe('filterByKind', () => {
  const items = [r('a'), r('b', true)]
  it('filters', () => {
    expect(filterByKind(items, 'all')).toHaveLength(2)
    expect(filterByKind(items, 'formula').map((i) => i.name)).toEqual(['a'])
    expect(filterByKind(items, 'cask').map((i) => i.name)).toEqual(['b'])
  })
})

describe('formatInstalls', () => {
  it('abbreviates', () => {
    expect(formatInstalls(950, 'en')).toBe('950')
    expect(formatInstalls(1234, 'en')).toBe('1.2K')
    expect(formatInstalls(1500000, 'en')).toBe('1.5M')
  })
})
