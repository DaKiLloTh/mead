import { describe, expect, it } from 'vitest'
import type { InstallOption } from './api'
import {
  chosenOf,
  compiles,
  headOffered,
  headWithheld,
  humanBytes,
  needsAcknowledgement,
  toggled,
  visibleOptions,
  withSourceBuild,
} from './installOptions'
import { fakeInstallPreview, previewItem } from '../test/installPreviewFixtures'

const opt = (id: string, extra: Partial<InstallOption> = {}): InstallOption => ({ id, flag: `--${id}`, ...extra })
const choices = [
  opt('build-from-source', { risk: 'build', conflicts: ['force-bottle'] }),
  opt('head', { risk: 'build', needsHead: true, conflicts: ['force-bottle'] }),
  opt('force-bottle', { conflicts: ['build-from-source', 'head'] }),
  opt('verbose'),
]

describe('headOffered', () => {
  it('needs a HEAD version from a tap Homebrew trusts', () => {
    expect(headOffered({ hasHead: true, trust: 'official' })).toBe(true)
    expect(headOffered({ hasHead: true, trust: 'trusted' })).toBe(true)
    expect(headOffered({ hasHead: true, trust: 'untrusted' })).toBe(false)
    expect(headOffered({ hasHead: true, trust: 'unknown' })).toBe(false)
    expect(headOffered({ hasHead: false, trust: 'official' })).toBe(false)
  })
  it('says when a HEAD version is held back for its tap', () => {
    expect(headWithheld({ hasHead: true, trust: 'untrusted' })).toBe(true)
    expect(headWithheld({ hasHead: false, trust: 'untrusted' })).toBe(false)
    expect(headWithheld({ hasHead: true, trust: 'official' })).toBe(false)
  })
})

describe('visibleOptions', () => {
  it('leaves out HEAD when the formula has none', () => {
    const ids = (hasHead: boolean, trust = 'official') => visibleOptions(choices, { hasHead, trust }).map((o) => o.id)
    expect(ids(false)).toEqual(['build-from-source', 'force-bottle', 'verbose'])
    expect(ids(true)).toEqual(['build-from-source', 'head', 'force-bottle', 'verbose'])
    expect(ids(true, 'untrusted')).toEqual(['build-from-source', 'force-bottle', 'verbose'])
  })
})

describe('chosenOf', () => {
  it('drops what is not offered, such as a remembered HEAD for a formula without one', () => {
    const shown = visibleOptions(choices, { hasHead: false, trust: 'official' })
    expect(chosenOf(['head', 'verbose', 'gone'], shown)).toEqual(['verbose'])
  })
})

describe('toggled', () => {
  it('adds and removes', () => {
    expect(toggled([], choices[3], true)).toEqual(['verbose'])
    expect(toggled(['verbose'], choices[3], false)).toEqual([])
  })
  it('turns off what brew refuses with the new one', () => {
    expect(toggled(['force-bottle', 'verbose'], choices[0], true)).toEqual(['verbose', 'build-from-source'])
    expect(toggled(['build-from-source', 'head'], choices[2], true)).toEqual(['force-bottle'])
  })
})

describe('compiles and needsAcknowledgement', () => {
  it('knows the options that build', () => {
    expect(compiles(['build-from-source'])).toBe(true)
    expect(compiles(['head'])).toBe(true)
    expect(compiles(['verbose', 'force-bottle'])).toBe(false)
    expect(compiles([])).toBe(false)
  })
  it('asks twice only for ignore-dependencies', () => {
    expect(needsAcknowledgement(['ignore-dependencies'])).toBe(true)
    expect(needsAcknowledgement(['only-dependencies'])).toBe(false)
  })
})

describe('withSourceBuild', () => {
  it('leaves the preview alone when nothing compiles', () => {
    const p = fakeInstallPreview()
    expect(withSourceBuild(p, ['verbose'])).toBe(p)
  })
  it('gives the requested package no size and says why, and keeps its dependencies sized', () => {
    const p = withSourceBuild(fakeInstallPreview(), ['build-from-source'])
    const [zbar, liblqr] = p.items
    expect(zbar.build).toBe('source')
    expect(zbar.download.known).toBe(false)
    expect(zbar.download.reason).toContain('build it from source')
    expect(zbar.disk.known).toBe(false)
    expect(liblqr.build).toBe('bottle')
    expect(liblqr.download.known).toBe(true)
    // Totals are what is known: only the dependency, and the total says so.
    expect(p.download).toEqual({ bytes: 66595, known: 1, unknown: 1, human: '66.6 KB' })
    expect(p.onDisk.unknown).toBe(1)
  })
  it('names HEAD as the reason when it is chosen', () => {
    const p = withSourceBuild(fakeInstallPreview(), ['head'])
    expect(p.items[0].download.reason).toContain('HEAD')
  })
  it('has no human total when nothing has a size', () => {
    const p = withSourceBuild({ ...fakeInstallPreview(), items: [previewItem('solo')] }, ['build-from-source'])
    expect(p.download).toEqual({ bytes: 0, known: 0, unknown: 1, human: undefined })
  })
  it('does not touch a cask, an installed package or one that failed', () => {
    const items = [
      previewItem('app', { isCask: true, build: 'download' }),
      previewItem('here', { alreadyInstalled: true }),
      previewItem('broken', { error: 'no info' }),
    ]
    const p = withSourceBuild({ ...fakeInstallPreview(), items }, ['build-from-source'])
    expect(p.items.map((i) => i.build)).toEqual(['download', 'bottle', 'bottle'])
  })
})

describe('humanBytes', () => {
  it('writes sizes as Homebrew does', () => {
    expect(humanBytes(0)).toBe('0 B')
    expect(humanBytes(66595)).toBe('66.6 KB')
    expect(humanBytes(1_000_000)).toBe('1 MB')
    expect(humanBytes(1_212_097)).toBe('1.2 MB')
    expect(humanBytes(999_999)).toBe('1 MB')
  })
})
