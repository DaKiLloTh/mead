import { describe, expect, it } from 'vitest'
import {
  appsToTrash,
  canKeep,
  copyCount,
  duplicateCount,
  folderOf,
  labelOf,
  packagesToUninstall,
  reasonOf,
  removedBy,
} from './duplicates'
import type { DuplicateGroup, DuplicateItem } from './api'

const item = (over: Partial<DuplicateItem>): DuplicateItem => ({
  kind: 'formula',
  name: 'x',
  fullName: 'x',
  tap: 'homebrew/core',
  version: '1',
  path: '',
  sizeBytes: 0,
  size: '',
  linked: false,
  neededBy: [],
  appStore: false,
  removable: true,
  ...over,
})
const group = (over: Partial<DuplicateGroup>): DuplicateGroup => ({
  id: 'g',
  kind: 'two-taps',
  name: 'python',
  commands: [],
  items: [],
  judged: true,
  sizeBytes: 0,
  ...over,
})

describe('reasonOf', () => {
  it('names the taps of one name from two taps', () => {
    const g = group({ items: [item({ tap: 'homebrew/core' }), item({ tap: 'acme/tools' })] })
    expect(reasonOf(g)).toEqual({
      key: 'duplicates.reasonTwoTaps',
      values: { name: 'python', taps: 'homebrew/core, acme/tools' },
    })
  })

  it('tells a shared name from a shared command', () => {
    expect(reasonOf(group({ kind: 'formula-and-cask', name: 'docker' }))).toEqual({
      key: 'duplicates.reasonSameName',
      values: { name: 'docker' },
    })
    expect(reasonOf(group({ kind: 'formula-and-cask', name: 'awscli', commands: ['aws', 'aws2'] }))).toEqual({
      key: 'duplicates.reasonCommand',
      values: { name: 'awscli', commands: 'aws, aws2' },
    })
  })

  it('names the folders of the extra copies of an app', () => {
    const g = group({
      kind: 'manual-copy',
      name: 'Firefox',
      items: [
        item({ kind: 'cask', path: '/Applications/Firefox.app' }),
        item({ kind: 'app', path: '/Users/me/Applications/Firefox.app' }),
        item({ kind: 'app', path: '/Users/me/Applications/Firefox 2.app' }),
      ],
    })
    expect(reasonOf(g)).toEqual({
      key: 'duplicates.reasonManualCopy',
      values: { name: 'Firefox', folders: '/Users/me/Applications' },
    })
  })

  it('lists versioned formulae by name', () => {
    const g = group({
      kind: 'versioned-linked',
      name: 'node',
      items: [item({ name: 'node', fullName: 'node' }), item({ name: 'node@22', fullName: 'node@22' })],
    })
    expect(reasonOf(g)).toEqual({ key: 'duplicates.reasonVersioned', values: { names: 'node, node@22' } })
  })
})

describe('keeping one copy', () => {
  const g = group({ items: [item({ removable: false }), item({}), item({})] })

  it('can keep a copy only when every other one can be removed', () => {
    expect([0, 1, 2].map((i) => canKeep(g, i))).toEqual([true, false, false])
  })

  it('removes the other copies', () => {
    expect(removedBy(g, 0)).toHaveLength(2)
    expect(removedBy(g, 1)).toHaveLength(2)
    expect(removedBy(g, 1)[0]).toBe(g.items[0])
  })

  it('splits what goes into packages to uninstall and apps for the Trash', () => {
    const gone = [
      item({ kind: 'formula', name: 'python', fullName: 'acme/tools/python' }),
      item({ kind: 'cask', name: 'docker', fullName: 'Docker' }),
      item({ kind: 'app', name: 'Firefox.app', path: '/Users/me/Applications/Firefox.app' }),
    ]
    expect(packagesToUninstall(gone)).toEqual([
      { name: 'acme/tools/python', isCask: false, zap: false },
      { name: 'docker', isCask: true, zap: false },
    ])
    expect(appsToTrash(gone).map((a) => a.path)).toEqual(['/Users/me/Applications/Firefox.app'])
  })
})

describe('small helpers', () => {
  it('names a copy', () => {
    expect(labelOf(item({ kind: 'app', name: 'Firefox.app' }))).toBe('Firefox.app')
    expect(labelOf(item({ kind: 'cask', name: 'docker', fullName: 'Docker' }))).toBe('docker')
    expect(labelOf(item({ kind: 'formula', name: 'python', fullName: 'acme/tools/python' }))).toBe('acme/tools/python')
    expect(labelOf(item({ name: 'jq', fullName: '' }))).toBe('jq')
  })

  it('counts and finds folders', () => {
    expect(copyCount(group({ items: [item({}), item({})] }))).toBe(2)
    expect(folderOf('/Applications/Firefox.app')).toBe('/Applications')
    expect(folderOf('Firefox.app')).toBe('Firefox.app')
    expect(duplicateCount(null)).toBeNull()
    expect(duplicateCount([])).toBe(0)
    expect(duplicateCount([group({})])).toBe(1)
  })
})
