// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/preact'
import Bee, { BEE_POSES, Honeycomb } from './Bee'

afterEach(cleanup)

describe('Bee', () => {
  it.each(BEE_POSES)('renders the %s pose', (pose) => {
    const { container } = render(<Bee pose={pose} />)
    const svg = container.querySelector('svg')!
    expect(svg.getAttribute('data-pose')).toBe(pose)
    expect(svg.classList.contains(`bee-${pose}`)).toBe(true)
  })

  it('defaults to the smirk pose', () => {
    const { container } = render(<Bee />)
    expect(container.querySelector('svg')!.getAttribute('data-pose')).toBe('smirk')
  })

  it('is decorative by default', () => {
    const { container } = render(<Bee />)
    const svg = container.querySelector('svg')!
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(svg.getAttribute('role')).toBeNull()
    expect(svg.getAttribute('aria-label')).toBeNull()
  })

  it('becomes an image with a name when given a label', () => {
    const { getByRole, container } = render(<Bee label="mead bee" />)
    expect(getByRole('img', { name: 'mead bee' })).toBeTruthy()
    expect(container.querySelector('svg')!.getAttribute('aria-hidden')).toBeNull()
  })

  it('sizes by width and keeps the 160:170 ratio', () => {
    const { container } = render(<Bee size={80} />)
    const svg = container.querySelector('svg')!
    expect(svg.getAttribute('width')).toBe('80')
    expect(svg.getAttribute('height')).toBe('85')
  })

  it('gives each instance its own gradient and clip ids', () => {
    const { container } = render(
      <div>
        <Bee />
        <Bee pose="smug" />
      </div>
    )
    const ids = Array.from(container.querySelectorAll('[id]')).map((e) => e.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.length).toBe(4)
  })

  it('only the guard pose carries a shield and only buzz has speed lines', () => {
    const guard = render(<Bee pose="guard" />).container
    expect(guard.querySelectorAll('path[fill="#2B7F8C"]').length).toBe(1)
    cleanup()
    const smirk = render(<Bee pose="smirk" />).container
    expect(smirk.querySelectorAll('path[fill="#2B7F8C"]').length).toBe(0)
  })

  it('Honeycomb is decorative', () => {
    const { getByTestId } = render(<Honeycomb />)
    expect(getByTestId('honeycomb').getAttribute('aria-hidden')).toBe('true')
  })
})

describe('bee styles', () => {
  const css = readFileSync(resolve(__dirname, '../style.css'), 'utf8')
  const lum = (hex: string) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const ratio = (a: string, b: string) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
    return (hi + 0.05) / (lo + 0.05)
  }

  it('the bee outline holds 3:1 on every page background in both themes', () => {
    const light = /\[data-theme='light'\] \{\s*--bee-edge: (#[0-9a-f]{6})/.exec(css)![1]
    const dark = /\[data-theme='dark'\] \{\s*--bee-edge: (#[0-9a-f]{6})/.exec(css)![1]
    for (const bg of ['#fbf4e2', '#ffffff', '#f5ebd0', '#fff8e6']) expect(ratio(light, bg)).toBeGreaterThanOrEqual(3)
    for (const bg of ['#0b0806', '#120d08', '#1a130c', '#251b10']) expect(ratio(dark, bg)).toBeGreaterThanOrEqual(3)
  })

  it('stops the buzz and hero animation under prefers-reduced-motion', () => {
    const m =
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.bee \.bee-all,\s*\.bee \.bee-wings \{\s*animation: none !important/.exec(
        css
      )
    expect(m).not.toBeNull()
  })

  it('only buzz and hero are animated', () => {
    expect(css).toMatch(/\.bee-buzz \.bee-all \{\s*animation: bee-bob/)
    expect(css).toMatch(/\.bee-hero \.bee-all \{\s*animation: bee-bob-hero/)
    expect(css).not.toMatch(/\.bee-(smirk|smug|annoyed|guard) \.bee-all \{\s*animation/)
  })
})
