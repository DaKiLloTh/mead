import { describe, expect, it } from 'vitest'
import { gitCouldNotSignIn, tapNameFor } from './tapAddress'

describe('tapNameFor', () => {
  it.each([
    ['acme/tools', 'acme/tools'],
    [' HashiCorp/homebrew-Tap ', 'hashicorp/tap'],
    ['homebrew-fans/tap', 'homebrew-fans/tap'],
  ])('%s becomes %s', (typed, name) => {
    expect(tapNameFor(typed)).toBe(name)
  })
})

describe('gitCouldNotSignIn', () => {
  it.each([
    "fatal: could not read Username for 'https://github.com': terminal prompts disabled",
    'git@gitlab.com: Permission denied (publickey).',
    'Host key verification failed.',
    'remote: HTTP Basic: Access denied\nfatal: Authentication failed for ...',
  ])('recognises %s', (output) => {
    expect(gitCouldNotSignIn(output)).toBe(true)
  })
  it('leaves other failures alone', () => {
    expect(gitCouldNotSignIn('Error: Cannot tap acme/tools: invalid syntax in tap!')).toBe(false)
    const refused =
      'connect to host localhost port 22: Connection refused\nfatal: Could not read from remote repository.'
    expect(gitCouldNotSignIn(refused)).toBe(false)
  })
})
