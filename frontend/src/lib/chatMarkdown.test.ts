import { describe, expect, it } from 'vitest'
import { parseBlocks, parseInline } from './chatMarkdown'

const li = (text: string, sub: ReturnType<typeof parseBlocks> = []) => ({ text, sub })

describe('parseBlocks', () => {
  it('splits paragraphs and joins wrapped lines', () => {
    expect(parseBlocks('one\ntwo\n\nthree')).toEqual([
      { type: 'p', text: 'one two' },
      { type: 'p', text: 'three' },
    ])
  })

  it('reads bullet and numbered lists', () => {
    expect(parseBlocks('- a\n* b\n\n1. c\n2) d')).toEqual([
      { type: 'ul', items: [li('a'), li('b')] },
      { type: 'ol', start: 1, items: [li('c'), li('d')] },
    ])
  })

  it('reads fenced code, even when it is not closed', () => {
    expect(parseBlocks('before\n```sh\nbrew install wget\n```\nafter')).toEqual([
      { type: 'p', text: 'before' },
      { type: 'code', text: 'brew install wget' },
      { type: 'p', text: 'after' },
    ])
    expect(parseBlocks('```\nopen')).toEqual([{ type: 'code', text: 'open' }])
  })

  it('leaves HTML as plain text', () => {
    expect(parseBlocks('<img src=x onerror=alert(1)>')).toEqual([{ type: 'p', text: '<img src=x onerror=alert(1)>' }])
  })

  it('reads headings of every level, with or without closing hashes', () => {
    expect(parseBlocks('# One\n## Two ##\n###### Six\nbody')).toEqual([
      { type: 'h', level: 1, text: 'One' },
      { type: 'h', level: 2, text: 'Two' },
      { type: 'h', level: 6, text: 'Six' },
      { type: 'p', text: 'body' },
    ])
    // Seven hashes, or none of the space, is just text.
    expect(parseBlocks('####### x\n#hashtag')).toEqual([{ type: 'p', text: '####### x #hashtag' }])
  })

  it('reads a horizontal rule', () => {
    expect(parseBlocks('a\n\n---\n\nb')).toEqual([{ type: 'p', text: 'a' }, { type: 'hr' }, { type: 'p', text: 'b' }])
  })

  it('reads a table, with alignment, escaped pipes and ragged rows', () => {
    const md = '| Name | Size |\n|:--|--:|\n| wget | 5 MB |\n| a\\|b |\n| x | y | z |\n\nafter'
    expect(parseBlocks(md)).toEqual([
      {
        type: 'table',
        head: ['Name', 'Size'],
        align: ['left', 'right'],
        rows: [
          ['wget', '5 MB'],
          ['a|b', ''],
          ['x', 'y'],
        ],
      },
      { type: 'p', text: 'after' },
    ])
    expect(parseBlocks('a | b\n--- | ---\n1 | 2')).toEqual([
      { type: 'table', head: ['a', 'b'], align: [undefined, undefined], rows: [['1', '2']] },
    ])
  })

  it('does not take a line with a pipe for a table without a separator row', () => {
    expect(parseBlocks('a | b\nc | d')).toEqual([{ type: 'p', text: 'a | b c | d' }])
    expect(parseBlocks('a | b\n---')).toEqual([{ type: 'p', text: 'a | b' }, { type: 'hr' }])
  })

  it('nests lists by indent, two or four spaces', () => {
    expect(parseBlocks('- a\n  - a1\n  - a2\n    1. deep\n- b\n    * b1')).toEqual([
      {
        type: 'ul',
        items: [
          li('a', [
            {
              type: 'ul',
              items: [li('a1'), li('a2', [{ type: 'ol', start: 1, items: [li('deep')] }])],
            },
          ]),
          li('b', [{ type: 'ul', items: [li('b1')] }]),
        ],
      },
    ])
  })

  it('keeps going at the outer level after a nested list ends', () => {
    expect(parseBlocks('1. a\n   - x\n2. b\n   - y\n3. c')).toEqual([
      {
        type: 'ol',
        start: 1,
        items: [li('a', [{ type: 'ul', items: [li('x')] }]), li('b', [{ type: 'ul', items: [li('y')] }]), li('c')],
      },
    ])
  })

  it('starts a list of another kind at the same level beside the first', () => {
    expect(parseBlocks('- a\n1. b')).toEqual([
      { type: 'ul', items: [li('a')] },
      { type: 'ol', start: 1, items: [li('b')] },
    ])
  })

  it('keeps the number a list starts at, also after something interrupts it', () => {
    expect(parseBlocks('3. c\n4. d')).toEqual([{ type: 'ol', start: 3, items: [li('c'), li('d')] }])
    expect(parseBlocks('1. one\n\nSome text.\n\n2. two\n3. three')).toEqual([
      { type: 'ol', start: 1, items: [li('one')] },
      { type: 'p', text: 'Some text.' },
      { type: 'ol', start: 2, items: [li('two'), li('three')] },
    ])
    expect(parseBlocks('1. run\n```sh\nbrew x\n```\n2. then')).toEqual([
      { type: 'ol', start: 1, items: [li('run')] },
      { type: 'code', text: 'brew x' },
      { type: 'ol', start: 2, items: [li('then')] },
    ])
  })

  it('keeps one list across blank lines between items', () => {
    expect(parseBlocks('1. a\n\n2. b\n\n3. c')).toEqual([{ type: 'ol', start: 1, items: [li('a'), li('b'), li('c')] }])
  })

  it('does not take a year at the start of a line for a list', () => {
    expect(parseBlocks('1999. was a good year.')).toEqual([{ type: 'p', text: '1999. was a good year.' }])
    expect(parseBlocks('999. is a list')).toEqual([{ type: 'ol', start: 999, items: [li('is a list')] }])
  })

  it('joins an indented line to the item above it', () => {
    expect(parseBlocks('- a\n  more of a\n- b')).toEqual([{ type: 'ul', items: [li('a more of a'), li('b')] }])
  })

  it('ends a list at a line that is not indented', () => {
    expect(parseBlocks('- a\nafter')).toEqual([
      { type: 'ul', items: [li('a')] },
      { type: 'p', text: 'after' },
    ])
  })

  it('copes with odd input', () => {
    expect(parseBlocks('')).toEqual([])
    expect(parseBlocks('   \n\n')).toEqual([])
    expect(parseBlocks('    - indented first')).toEqual([{ type: 'ul', items: [li('indented first')] }])
    expect(parseBlocks('- a\r\n- b')).toEqual([{ type: 'ul', items: [li('a'), li('b')] }])
    expect(parseBlocks('  - x\n- y\n    - z')).toHaveLength(1)
  })
})

describe('parseInline', () => {
  it('finds code and bold', () => {
    expect(parseInline('use `wget` for **files** ok')).toEqual([
      { type: 'text', text: 'use ' },
      { type: 'code', text: 'wget' },
      { type: 'text', text: ' for ' },
      { type: 'bold', text: 'files' },
      { type: 'text', text: ' ok' },
    ])
  })

  it('keeps a lone asterisk inside bold', () => {
    expect(parseInline('**bold with * star** and **a*b**')).toEqual([
      { type: 'bold', text: 'bold with * star' },
      { type: 'text', text: ' and ' },
      { type: 'bold', text: 'a*b' },
    ])
    expect(parseInline('2 ** 3 ** 4')).toEqual([{ type: 'text', text: '2 ** 3 ** 4' }])
  })

  it('makes links of http and https addresses only', () => {
    expect(parseInline('see [Homebrew](https://brew.sh/docs?a=1) and http://example.com/x.')).toEqual([
      { type: 'text', text: 'see ' },
      { type: 'link', text: 'Homebrew', href: 'https://brew.sh/docs?a=1' },
      { type: 'text', text: ' and ' },
      { type: 'link', text: 'http://example.com/x', href: 'http://example.com/x' },
      { type: 'text', text: '.' },
    ])
    for (const bad of ['[x](javascript:alert(1))', '[x](file:///etc/passwd)', '[x](ftp://a.b)', '[x](//evil.com)']) {
      expect(parseInline(bad).every((p) => p.type !== 'link')).toBe(true)
    }
  })

  it('does not link inside code', () => {
    expect(parseInline('`https://a.b`')).toEqual([{ type: 'code', text: 'https://a.b' }])
  })

  it('leaves HTML as text', () => {
    expect(parseInline('<a href="javascript:x">y</a>')).toEqual([
      { type: 'text', text: '<a href="javascript:x">y</a>' },
    ])
  })
})
