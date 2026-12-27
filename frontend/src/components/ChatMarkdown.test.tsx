// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/preact'

const openURL = vi.hoisted(() => vi.fn())
vi.mock('@wailsio/runtime', () => ({ Browser: { OpenURL: openURL } }))

import ChatMarkdown from './ChatMarkdown'

afterEach(() => {
  cleanup()
  openURL.mockReset()
})

describe('ChatMarkdown', () => {
  it('draws headings, a table, nested lists and a list that starts at its own number', () => {
    const v = render(
      <ChatMarkdown text={'# Big\n#### Small\n\n| a | b |\n|--|--|\n| 1 | 2 |\n\n- x\n  - y\n\n5. five\n6. six'} />
    )
    expect(v.getByRole('heading', { level: 3, name: 'Big' })).toBeTruthy()
    expect(v.getByRole('heading', { level: 4, name: 'Small' })).toBeTruthy()
    expect(v.getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['a', 'b'])
    expect(v.getAllByRole('cell').map((c) => c.textContent)).toEqual(['1', '2'])
    expect(v.container.querySelectorAll('ul ul li')).toHaveLength(1)
    expect(v.container.querySelector('ol')!.getAttribute('start')).toBe('5')
  })

  it('opens a link in the browser instead of in the app', () => {
    const v = render(<ChatMarkdown text="see [Homebrew](https://brew.sh) now" />)
    const link = v.getByRole('link', { name: 'Homebrew' })
    expect(link.getAttribute('href')).toBe('https://brew.sh')
    expect(fireEvent.click(link)).toBe(false) // default prevented
    expect(openURL).toHaveBeenCalledWith('https://brew.sh')
  })

  it('makes no link or element out of anything but http and https addresses and plain text', () => {
    const v = render(
      <ChatMarkdown text={'[x](javascript:alert(1)) <a href="javascript:x">e</a> <img src=x onerror=alert(1)> **b**'} />
    )
    expect(v.container.querySelectorAll('a')).toHaveLength(0)
    expect(v.container.querySelector('img')).toBeNull()
    expect(v.container.textContent).toContain('<img src=x onerror=alert(1)>')
    expect(v.container.querySelector('strong')!.textContent).toBe('b')
  })

  it('keeps bold with an asterisk inside', () => {
    const v = render(<ChatMarkdown text="**bold with * star**" />)
    expect(v.container.querySelector('strong')!.textContent).toBe('bold with * star')
  })
})
