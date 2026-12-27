// @vitest-environment happy-dom
import { afterEach } from 'vitest'
import { cleanup, render, screen } from '@testing-library/preact'
import { describe, expect, it } from 'vitest'
import StatusBanner from './StatusBanner'
import SummaryStat from './SummaryStat'

afterEach(cleanup)

describe('StatusBanner', () => {
  it('shows the title, text and actions', () => {
    render(
      <StatusBanner tone="bad" title="Stung by 2" actions={<button type="button">Scan</button>}>
        details
      </StatusBanner>
    )
    expect(screen.getByRole('heading', { name: 'Stung by 2' })).toBeTruthy()
    expect(screen.getByText('details')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Scan' })).toBeTruthy()
  })

  it('draws a decorative bee only when given a pose', () => {
    const { container, rerender } = render(<StatusBanner title="t" />)
    expect(container.querySelector('svg')).toBeNull()
    rerender(<StatusBanner title="t" pose="guard" />)
    expect(container.querySelector('svg[aria-hidden="true"]')).not.toBeNull()
    expect(screen.queryByRole('img')).toBeNull()
  })
})

describe('SummaryStat', () => {
  it('shows label, value and hint', () => {
    render(<SummaryStat label="Affected" value={3} hint="of 40" tone="bad" />)
    expect(screen.getByText('Affected')).toBeTruthy()
    expect(screen.getByText('3').className).toContain('text-error')
    expect(screen.getByText('of 40')).toBeTruthy()
  })
})
