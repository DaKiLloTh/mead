import { describe, expect, it } from 'vitest'
import { hasWork, previewItemFor, shortList, skipReasonKey, sourceFiles } from './projectSetup'
import { fakeProjectPlan, fakeProjectPreview, projectItem } from '../test/projectFixtures'

describe('previewItemFor', () => {
  it('finds the formula in the preview, by name', () => {
    expect(previewItemFor(fakeProjectPreview(), 'node@22')?.version).toBe('22.11.0')
  })

  it('has nothing for a formula that is not there, no preview, or no formula', () => {
    expect(previewItemFor(fakeProjectPreview(), 'wget')).toBeNull()
    expect(previewItemFor(null, 'node@22')).toBeNull()
    expect(previewItemFor(fakeProjectPreview(), '')).toBeNull()
  })

  it('ignores a cask of the same name', () => {
    const p = fakeProjectPreview()
    p.items[0] = { ...p.items[0], isCask: true }
    expect(previewItemFor(p, 'node@22')).toBeNull()
  })
})

it('lists each file once, in order', () => {
  const item = projectItem('node', {
    sources: [
      { file: '.nvmrc', detail: '', version: '22' },
      { file: 'package.json', detail: 'engines.node', version: '>=20' },
      { file: 'package.json', detail: 'volta.node', version: '22' },
    ],
  })
  expect(sourceFiles(item)).toEqual(['.nvmrc', 'package.json'])
})

it('shortens a long list and says how many were left out', () => {
  expect(shortList(['a', 'b'], 3)).toEqual({ shown: ['a', 'b'], more: 0 })
  expect(shortList(['a', 'b', 'c', 'd'], 3)).toEqual({ shown: ['a', 'b', 'c'], more: 1 })
})

it('names only reasons it has words for', () => {
  expect(skipReasonKey('secret')).toBe('secret')
  expect(skipReasonKey('tooLarge')).toBe('tooLarge')
  expect(skipReasonKey('something new')).toBe('notFile')
})

it('knows when there is something to install', () => {
  expect(hasWork(fakeProjectPlan().items)).toBe(true)
  expect(hasWork(fakeProjectPlan().items.filter((i) => i.status !== 'install'))).toBe(false)
  expect(hasWork([projectItem('go', { status: 'mismatch', formula: '' })])).toBe(false)
})
