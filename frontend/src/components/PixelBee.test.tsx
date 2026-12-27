// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/preact'
import PixelBee from './PixelBee'

afterEach(cleanup)

it('is decorative unless it has a label', () => {
  const { container } = render(<PixelBee />)
  const svg = container.querySelector('svg')!
  expect(svg.getAttribute('aria-hidden')).toBe('true')
  expect(svg.getAttribute('role')).toBeNull()
})

it('exposes a labelled bee as an image', () => {
  const { getByRole } = render(<PixelBee label="Meadow" />)
  expect(getByRole('img', { name: 'Meadow' })).toBeTruthy()
})

it('scales by whole pixels and tags the pose', () => {
  const { container } = render(<PixelBee pose="grumpy" scale={2.6} />)
  const svg = container.querySelector('svg')!
  expect(svg.getAttribute('width')).toBe('48')
  expect(svg.getAttribute('data-pose')).toBe('grumpy')
  expect(svg.classList.contains('pixel-bee-grumpy')).toBe(true)
  expect(svg.querySelectorAll('.px-wings-up rect').length).toBeGreaterThan(0)
  expect(svg.querySelectorAll('.px-wings-down rect').length).toBeGreaterThan(0)
})
