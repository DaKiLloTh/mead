// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/preact'
import CommandText, { splitFlags } from './CommandText'

afterEach(cleanup)

describe('splitFlags', () => {
  it('picks out flags and leaves hyphenated words alone', () => {
    expect(splitFlags('Install ripgrep-all (--build-from-source)')).toEqual([
      'Install ripgrep-all (',
      '--build-from-source',
      ')',
    ])
    expect(splitFlags('well-known and -v')).toEqual(['well-known and ', '-v', ''])
    expect(splitFlags('Install foo (--with-bar=baz, --HEAD)')).toEqual([
      'Install foo (',
      '--with-bar=baz',
      ', ',
      '--HEAD',
      ')',
    ])
    expect(splitFlags('plain text')).toEqual(['plain text'])
    expect(splitFlags('a -- b')).toEqual(['a -- b'])
  })
})

describe('CommandText', () => {
  it('sets each flag in the mono font and keeps the text intact', () => {
    const { container } = render(
      <span>
        <CommandText text="Install ripgrep-all (--build-from-source, --HEAD)" />
      </span>
    )
    const flags = [...container.querySelectorAll('code.font-mono')].map((c) => c.textContent)
    expect(flags).toEqual(['--build-from-source', '--HEAD'])
    expect(container.textContent).toBe('Install ripgrep-all (--build-from-source, --HEAD)')
  })

  it('renders text without flags as it is', () => {
    const { container } = render(
      <span>
        <CommandText text="wget installed" />
      </span>
    )
    expect(container.querySelector('code')).toBeNull()
    expect(container.textContent).toBe('wget installed')
  })
})
