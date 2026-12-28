// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/preact'
import Bee, { BEE_POSES, Honeycomb } from './Bee'

afterEach(cleanup)

describe('Bee', () => {
  it.each(BEE_POSES)('renders the %s pose as still pixel art', (pose) => {
    const { container } = render(<Bee pose={pose} />)
    const svg = container.querySelector('svg')!
    expect(svg.getAttribute('data-pose')).toBe(pose)
    expect(svg.classList.contains(`bee-${pose}`)).toBe(true)
    expect(svg.classList.contains('pixel-bee')).toBe(true)
  })

  it.each(BEE_POSES)('never animates the %s pose (only a scowl keeps its wings down)', (pose) => {
    const svg = render(<Bee pose={pose} />).container.querySelector('svg')!
    const animated = ['idle', 'busy'].some((p) => svg.classList.contains(`pixel-bee-${p}`))
    expect(animated).toBe(false)
  })

  it('defaults to the smirk pose', () => {
    const { container } = render(<Bee />)
    expect(container.querySelector('svg')!.getAttribute('data-pose')).toBe('smirk')
  })

  it('is decorative by default', () => {
    const svg = render(<Bee />).container.querySelector('svg')!
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(svg.getAttribute('role')).toBeNull()
  })

  it('becomes an image with a name when given a label', () => {
    const { getByRole, container } = render(<Bee label="mead bee" />)
    expect(getByRole('img', { name: 'mead bee' })).toBeTruthy()
    expect(container.querySelector('svg')!.getAttribute('aria-hidden')).toBeNull()
  })

  it('sizes in whole art pixels so the edges stay crisp', () => {
    const w = (size: number) =>
      render(<Bee size={size} />)
        .container.querySelector('svg')!
        .getAttribute('width')
    expect(w(96)).toBe('96')
    expect(w(88)).toBe('96')
    expect(w(36)).toBe('32')
    expect(w(4)).toBe('16')
  })

  it('Honeycomb is decorative', () => {
    const { getByTestId } = render(<Honeycomb />)
    expect(getByTestId('honeycomb').getAttribute('aria-hidden')).toBe('true')
  })
})
