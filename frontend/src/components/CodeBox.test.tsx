// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/preact'
import CodeBox from './CodeBox'

afterEach(cleanup)

describe('CodeBox', () => {
  it('is a focusable, named region holding the text', () => {
    render(<CodeBox label="Dependency tree">a\nb</CodeBox>)
    const box = screen.getByRole('region', { name: 'Dependency tree' })
    expect(box.tagName).toBe('PRE')
    expect(box.getAttribute('tabindex')).toBe('0')
    expect(box.className).toContain('overflow-x-auto')
    expect(box.textContent).toBe('a\\nb')
  })

  it('takes size classes and keeps long lines whole unless asked to wrap', () => {
    const { container, rerender } = render(
      <CodeBox label="x" className="max-h-40 mt-2">
        t
      </CodeBox>
    )
    expect(container.querySelector('pre')!.className).toContain('max-h-40 mt-2')
    expect(container.querySelector('code')!.className).toContain('whitespace-pre')
    rerender(
      <CodeBox label="x" nowrap={false}>
        t
      </CodeBox>
    )
    expect(container.querySelector('code')!.className).not.toContain('whitespace-pre')
  })
})
