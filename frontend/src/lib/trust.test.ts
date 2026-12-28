import { describe, expect, it, vi } from 'vitest'

vi.mock('./api', () => ({ api: {} }))
vi.mock('../context/JobsContext', () => ({ useJobs: vi.fn() }))

import { untrustedRefusal } from './trust'

describe('untrustedRefusal', () => {
  it('finds the item and its tap in what Homebrew prints', () => {
    const out =
      'Error: Refusing to load formula hashicorp/tap/terraform from untrusted tap hashicorp/tap.\n' +
      'Run `brew trust --formula hashicorp/tap/terraform` or `brew trust hashicorp/tap` to trust it.'
    expect(untrustedRefusal(out)).toEqual({ kind: 'formula', name: 'hashicorp/tap/terraform', tap: 'hashicorp/tap' })
  })

  it.each(['formula', 'cask', 'command'])('knows a %s', (kind) => {
    expect(untrustedRefusal(`Refusing to load ${kind} a/b/c from untrusted tap a/b.`)).toEqual({
      kind,
      name: 'a/b/c',
      tap: 'a/b',
    })
  })

  it('keeps dots, plus signs and @ inside a name but not the full stop after the tap', () => {
    expect(untrustedRefusal('Refusing to load formula me/my.tap/node@18+x from untrusted tap me/my.tap.')).toEqual({
      kind: 'formula',
      name: 'me/my.tap/node@18+x',
      tap: 'me/my.tap',
    })
  })

  it('is null for other errors and for no output', () => {
    expect(untrustedRefusal('Error: No available formula')).toBeNull()
    expect(untrustedRefusal('Skipping a/b because it is not trusted.')).toBeNull()
    expect(untrustedRefusal('')).toBeNull()
    expect(untrustedRefusal(undefined)).toBeNull()
  })
})
