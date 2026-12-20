import { expect, it } from 'vitest'
import { parseWindow } from './thisWindow'

it('reads what a window shows from its address', () => {
  expect(parseWindow('')).toEqual({ kind: 'main' })
  expect(parseWindow('?run=go%3Aupdates')).toEqual({ kind: 'main', run: 'go:updates' })
  expect(parseWindow('?window=settings')).toEqual({ kind: 'settings' })
  expect(parseWindow('?name=gcc%4014&window=package')).toEqual({ kind: 'package', name: 'gcc@14', isCask: false })
  expect(parseWindow('?cask=1&name=a%2Fb%2Fc&window=package')).toEqual({ kind: 'package', name: 'a/b/c', isCask: true })
})

it('falls back to the main window', () => {
  expect(parseWindow('?window=package')).toEqual({ kind: 'main' })
  expect(parseWindow('?window=other')).toEqual({ kind: 'main' })
})
