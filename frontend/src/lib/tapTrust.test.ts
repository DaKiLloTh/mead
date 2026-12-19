import { describe, expect, it, vi } from 'vitest'

vi.mock('./api', () => ({ api: {} }))
vi.mock('../context/JobsContext', () => ({ useJobs: vi.fn() }))

import { untrustedTapIn } from './tapTrust'

describe('untrustedTapIn', () => {
  it("finds the tap in Homebrew's refusal", () => {
    const out =
      'Error: Refusing to load cask hashicorp/tap/hashicorp-vagrant from untrusted tap hashicorp/tap.\n' +
      'Run `brew trust --cask hashicorp/tap/hashicorp-vagrant` or `brew trust hashicorp/tap` to trust it.'
    expect(untrustedTapIn(out)).toBe('hashicorp/tap')
  })

  it('keeps dots inside a name but drops the full stop after it', () => {
    expect(untrustedTapIn('from untrusted tap me/my.tap.v2.')).toBe('me/my.tap.v2')
  })

  it('returns null for other errors and for no output', () => {
    expect(untrustedTapIn('Error: No available formula')).toBeNull()
    expect(untrustedTapIn('')).toBeNull()
    expect(untrustedTapIn(undefined)).toBeNull()
  })
})
