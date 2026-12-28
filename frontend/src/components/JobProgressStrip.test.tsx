// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: Record<string, unknown>) => (o ? `${key}(${Object.values(o).join(',')})` : key),
  }),
}))

import JobProgressStrip from './JobProgressStrip'

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(100_000)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('JobProgressStrip', () => {
  it('shows the step, package, count, percent and time with a determinate bar', () => {
    render(
      <JobProgressStrip
        startedAt={100_000 - 83_000}
        progress={{ step: 'downloading', package: 'ripgrep', index: 3, total: 12, percent: 45 }}
      />
    )
    const group = screen.getByRole('group', { name: 'jobProgress.label' })
    expect(group.getAttribute('data-step')).toBe('downloading')
    expect(screen.getByTestId('progress-text').textContent).toBe(
      'jobProgress.steps.downloading \u00b7 ripgrep \u00b7 jobProgress.counter(3,12) \u00b7 jobProgress.percent(45) \u00b7 jobProgress.elapsed(1:23)'
    )
    const bar = group.querySelector('progress')!
    expect(bar.getAttribute('value')).toBe('45')
    expect(bar.getAttribute('max')).toBe('100')
  })

  it('has an indeterminate bar when brew printed no percentage', () => {
    const { container } = render(<JobProgressStrip startedAt={100_000} progress={{ step: 'building', percent: -1 }} />)
    const bar = container.querySelector('progress')!
    expect(bar.hasAttribute('value')).toBe(false)
  })

  it('counts the time up every second', () => {
    render(<JobProgressStrip startedAt={100_000} progress={{ step: 'pouring', percent: -1 }} />)
    expect(screen.getByTestId('progress-text').textContent).toContain('jobProgress.elapsed(0:00)')
    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(screen.getByTestId('progress-text').textContent).toContain('jobProgress.elapsed(0:03)')
  })

  it('shows nothing when brew said nothing mead understands', () => {
    const { container } = render(<JobProgressStrip startedAt={0} progress={undefined} />)
    expect(container.innerHTML).toBe('')
    const second = render(<JobProgressStrip startedAt={0} progress={{ step: 'frobnicating', percent: -1 }} />)
    expect(second.container.innerHTML).toBe('')
  })
})
