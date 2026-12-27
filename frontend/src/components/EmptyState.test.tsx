// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/preact'
import EmptyState from './EmptyState'
import LoadingRow from './LoadingRow'
import { ClockIcon } from './Icons'

afterEach(cleanup)

describe('EmptyState', () => {
  it('shows the message with a smirking bee by default', () => {
    const { container } = render(<EmptyState>Nothing here</EmptyState>)
    expect(screen.getByText('Nothing here')).toBeTruthy()
    expect(container.querySelector('svg.bee')!.getAttribute('data-pose')).toBe('smirk')
    expect(screen.getByTestId('honeycomb')).toBeTruthy()
  })

  it('takes a pose', () => {
    const { container } = render(<EmptyState pose="smug">Up to date</EmptyState>)
    expect(container.querySelector('svg.bee')!.getAttribute('data-pose')).toBe('smug')
  })

  it('pose={false} drops the bee and shows the icon', () => {
    const { container } = render(
      <EmptyState pose={false} icon={ClockIcon}>
        Plain
      </EmptyState>
    )
    expect(container.querySelector('svg.bee')).toBeNull()
    expect(screen.queryByTestId('honeycomb')).toBeNull()
    expect(container.querySelector('svg')).toBeTruthy()
  })

  it('keeps the honeycomb out of the text block', () => {
    const { container } = render(<EmptyState>Words</EmptyState>)
    const comb = screen.getByTestId('honeycomb')
    expect(comb.parentElement!.textContent).toBe('')
    expect(container.firstElementChild!.textContent).toBe('Words')
  })
})

describe('LoadingRow', () => {
  it('shows the buzz bee and the message', () => {
    const { container } = render(<LoadingRow>Loading…</LoadingRow>)
    expect(screen.getByText(/Loading/)).toBeTruthy()
    expect(container.querySelector('svg.bee')!.getAttribute('data-pose')).toBe('buzz')
  })

  it('can turn the bee off', () => {
    const { container } = render(<LoadingRow bee={false}>Loading…</LoadingRow>)
    expect(container.querySelector('svg.bee')).toBeNull()
    expect(container.querySelector('.loading')).toBeTruthy()
  })
})
