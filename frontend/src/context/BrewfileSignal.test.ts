import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  api: {
    brewfileEntries: vi.fn(),
    addToBrewfile: vi.fn(),
    removeFromBrewfile: vi.fn(),
  },
}))
vi.mock('../lib/api', () => ({ api: m.api }))

import { brewfileEntries, isInBrewfile, loadBrewfileEntries, toggleInBrewfile } from './BrewfileSignal'

beforeEach(() => {
  vi.resetAllMocks()
  brewfileEntries.value = []
})

describe('isInBrewfile', () => {
  const entries = [
    { kind: 'brew', name: 'hashicorp/tap/terraform' },
    { kind: 'cask', name: 'Firefox' },
  ]
  it('matches short and full names, case-insensitively', () => {
    expect(isInBrewfile(entries, 'terraform', false)).toBe(true)
    expect(isInBrewfile(entries, 'firefox', true)).toBe(true)
  })
  it('does not mix formulae and casks', () => {
    expect(isInBrewfile(entries, 'firefox', false)).toBe(false)
    expect(isInBrewfile(entries, 'wget', false)).toBe(false)
  })
})

describe('loadBrewfileEntries', () => {
  it('stores what the backend reads', async () => {
    m.api.brewfileEntries.mockResolvedValue([{ kind: 'brew', name: 'wget' }])
    await loadBrewfileEntries()
    expect(brewfileEntries.value).toHaveLength(1)
  })
  it('falls back to empty on an error or null', async () => {
    m.api.brewfileEntries.mockRejectedValue(new Error('nope'))
    await loadBrewfileEntries()
    expect(brewfileEntries.value).toEqual([])
    m.api.brewfileEntries.mockResolvedValue(null)
    await loadBrewfileEntries()
    expect(brewfileEntries.value).toEqual([])
  })
})

describe('toggleInBrewfile', () => {
  it('adds a package that is not listed', async () => {
    m.api.addToBrewfile.mockResolvedValue(undefined)
    m.api.brewfileEntries.mockResolvedValue([{ kind: 'brew', name: 'wget' }])
    expect(await toggleInBrewfile('wget', 'homebrew/core', false)).toBe(true)
    expect(m.api.addToBrewfile).toHaveBeenCalledWith('wget', 'homebrew/core', false)
  })
  it('removes one that is listed', async () => {
    brewfileEntries.value = [{ kind: 'cask', name: 'firefox' }]
    m.api.removeFromBrewfile.mockResolvedValue(undefined)
    m.api.brewfileEntries.mockResolvedValue([])
    expect(await toggleInBrewfile('firefox', '', true)).toBe(false)
    expect(m.api.removeFromBrewfile).toHaveBeenCalledWith('firefox', true)
  })
})
