import { describe, expect, it } from 'vitest'
import { badgesFor, sizeOf, totalOf, vulnsOf } from './installPreview'
import { previewItem } from '../test/installPreviewFixtures'

const ids = (item: Parameters<typeof badgesFor>[0], later = {}) => badgesFor(item, later).map((b) => b.id)

describe('badgesFor', () => {
  it('has only the attestation for an ordinary bottle from an official tap', () => {
    expect(ids(previewItem('wget'))).toEqual(['attested'])
  })

  it("flags a build from source, with Homebrew's reason", () => {
    const [source] = badgesFor(previewItem('x', { build: 'source', buildReason: 'no bottle' }))
    expect(source).toMatchObject({ id: 'source', tone: 'warning', title: 'no bottle' })
  })

  it('flags an untrusted tap, and says when trust is unknown', () => {
    expect(ids(previewItem('x', { trust: { state: 'untrusted' }, tap: 'a/b' }))).toContain('untrusted')
    const unknown = badgesFor(previewItem('x', { trust: { state: 'unknown', reason: 'old Homebrew' } })).find(
      (b) => b.id === 'trust-unknown'
    )
    expect(unknown).toMatchObject({ tone: 'neutral', title: 'old Homebrew' })
    expect(ids(previewItem('x', { trust: { state: 'trusted' } }))).not.toContain('untrusted')
  })

  it('flags a cask that asks for a password', () => {
    const cask = previewItem('zoom', { isCask: true, needsAdmin: true, adminReason: 'pkg' })
    expect(badgesFor(cask).find((b) => b.id === 'admin')).toMatchObject({ tone: 'warning', title: 'pkg' })
  })

  it('shows the attestation as published, missing or unknown, and never for a cask', () => {
    expect(ids(previewItem('x', { attestation: { state: 'none' } }))).toContain('no-attestation')
    expect(ids(previewItem('x', { attestation: { state: 'unknown', reason: 'down' } }))).toContain(
      'attestation-unknown'
    )
    expect(ids(previewItem('x', { build: 'source', attestation: { state: 'unknown' } }))).not.toContain(
      'attestation-unknown'
    )
    expect(
      ids(
        previewItem('x', {
          isCask: true,
          attestation: { state: 'unknown' },
          vulns: { state: 'unknown', open: 0, patched: 0 },
        })
      )
    ).toEqual([])
  })

  it('counts open vulnerabilities with their ids, and ignores patched ones', () => {
    const vulns = { state: 'checked', open: 2, patched: 1, highest: 'high', ids: ['CVE-1', 'CVE-2'] }
    expect(badgesFor(previewItem('x', { vulns })).find((b) => b.id === 'vulns')).toMatchObject({
      tone: 'error',
      params: { count: 2 },
      title: 'CVE-1, CVE-2',
    })
    expect(ids(previewItem('x', { vulns: { state: 'checked', open: 0, patched: 3 } }))).not.toContain('vulns')
  })

  it('says a vulnerability check is pending, then uses its answer, and says when it is unknown', () => {
    const pending = previewItem('x', { vulns: { state: 'pending', open: 0, patched: 0 } })
    expect(ids(pending)).toContain('vulns-pending')
    expect(ids(pending, { x: { state: 'checked', open: 1, patched: 0 } })).toContain('vulns')
    expect(ids(pending, { x: { state: 'unknown', open: 0, patched: 0, reason: 'offline' } })).toContain('vulns-unknown')
  })

  it('has no badges for what is already installed or could not be read', () => {
    expect(badgesFor(previewItem('x', { alreadyInstalled: true, build: 'source' }))).toEqual([])
    expect(badgesFor(previewItem('x', { error: 'no such formula' }))).toEqual([])
  })

  it('flags deprecated and disabled packages', () => {
    expect(ids(previewItem('x', { deprecated: true, disabled: true }))).toEqual(
      expect.arrayContaining(['deprecated', 'disabled'])
    )
  })
})

describe('vulnsOf', () => {
  it('finds a later answer by full name first, then by name', () => {
    const item = previewItem('tool', { fullName: 'a/b/tool', vulns: { state: 'pending', open: 0, patched: 0 } })
    expect(vulnsOf(item, { 'a/b/tool': { state: 'checked', open: 4, patched: 0 } }).open).toBe(4)
    expect(vulnsOf(item, { tool: { state: 'checked', open: 2, patched: 0 } }).open).toBe(2)
    expect(vulnsOf(item, {}).state).toBe('pending')
  })

  it('keeps what the preview already said once it is not pending', () => {
    const item = previewItem('x', { vulns: { state: 'checked', open: 1, patched: 0 } })
    expect(vulnsOf(item, { x: { state: 'checked', open: 9, patched: 0 } }).open).toBe(1)
  })
})

describe('sizes', () => {
  it('shows a known size and nothing for an unknown one', () => {
    expect(sizeOf({ known: true, bytes: 5, human: '5 B' })).toBe('5 B')
    expect(sizeOf({ known: true, bytes: 5 })).toBe('5')
    expect(sizeOf({ known: false, bytes: 0, reason: 'x' })).toBeNull()
  })

  it('says a total is partial when some sizes are missing, and has none when nothing is known', () => {
    expect(totalOf({ human: '1 MB', known: 2, unknown: 0 })).toEqual({ size: '1 MB', partial: false })
    expect(totalOf({ human: '1 MB', known: 2, unknown: 1 })).toEqual({ size: '1 MB', partial: true })
    expect(totalOf({ known: 0, unknown: 3 })).toBeNull()
  })
})
