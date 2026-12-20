// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { parseSkipped, skippedTypes } from './BrewfileExportSignal'

describe('parseSkipped', () => {
  it('keeps only groups that exist', () => {
    expect(parseSkipped('["mas","gone","editors"]')).toEqual(['mas', 'editors'])
  })
  it.each([null, '', 'nope', '{}', '3'])('exports everything for %j', (stored) => {
    expect(parseSkipped(stored)).toEqual([])
  })
})

describe('skippedTypes', () => {
  it('turns groups into Brewfile entry types', () => {
    expect(skippedTypes([])).toEqual([])
    expect(skippedTypes(['editors', 'formulae'])).toEqual(['formula', 'vscode'])
    expect(skippedTypes(['other'])).toContain('npm')
  })
})

describe('exportSkippedSignal', () => {
  it('remembers the choice the next time mead opens', async () => {
    const first = await import('./BrewfileExportSignal')
    first.toggleExportGroup('editors', false)
    first.toggleExportGroup('mas', false)
    first.toggleExportGroup('mas', true)
    vi.resetModules()
    const next = await import('./BrewfileExportSignal')
    expect(next.exportSkippedSignal.value).toEqual(['editors'])
  })
})
