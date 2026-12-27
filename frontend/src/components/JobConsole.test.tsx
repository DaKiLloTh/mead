// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

const mockJobs = vi.hoisted(() => ({ value: [] as unknown[], open: false }))

vi.mock('../context/JobsContext', async () => {
  const { signal } = await import('@preact/signals')
  return {
    jobsSignal: {
      get value() {
        return mockJobs.value
      },
    },
    selectedJobIdSignal: signal(null),
    useJobs: () => ({
      jobs: mockJobs.value,
      activeCount: mockJobs.value.some((j) => (j as { status: string }).status === 'running') ? 1 : 0,
      consoleOpen: mockJobs.open,
      setConsoleOpen: vi.fn(),
      selectedJobId: null,
      setSelectedJobId: vi.fn(),
      cancelJob: vi.fn(),
      clearFinishedJobs: vi.fn(),
    }),
  }
})

vi.mock('../lib/api', () => ({ api: { sendJobInput: vi.fn(), gistLogs: vi.fn() } }))

import JobConsole from './JobConsole'
import { consoleHeightSignal } from '../context/ConsoleHeightSignal'

afterEach(cleanup)

describe('JobConsole', () => {
  it('renders without crashing when there are no jobs', () => {
    expect(() => render(<JobConsole />)).not.toThrow()
  })

  it('keeps brew spacing, marks errors and uses icons for close and collapse', () => {
    mockJobs.value = [
      {
        id: 'j1',
        title: 'Upgrade wget',
        status: 'error',
        exitCode: 1,
        startedAt: 0,
        endedAt: 1,
        quiet: false,
        interactive: false,
        lines: [
          { stream: 'stdout', text: 'name     version' },
          { stream: 'stderr', text: 'Error: boom' },
        ],
      },
    ]
    mockJobs.open = true
    const { container } = render(<JobConsole />)
    const out = container.querySelector('[data-stream="stdout"]')!
    const err = container.querySelector('[data-stream="stderr"]')!
    expect(out.className).toContain('whitespace-pre-wrap')
    expect(err.className).toContain('whitespace-pre-wrap')
    expect(err.className).toContain('text-error')
    expect(out.className).not.toContain('text-error')
    const close = screen.getByLabelText('jobConsole.closeTooltip')
    expect(close.querySelector('svg')).toBeTruthy()
    expect(close.textContent).toBe('')
    const header = container.querySelector('[aria-expanded="true"]')!
    expect(header.querySelector('svg')).toBeTruthy()
    expect(header.textContent).not.toMatch(/[▾▴]/)
  })

  it('publishes its measured height for the toasts, and clears it when it goes away', async () => {
    let resize: () => void = () => {}
    let height = 40
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          resize = cb
        }
        observe() {}
        disconnect() {}
      }
    )
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(() => ({ height }) as DOMRect)
    mockJobs.value = [
      { id: 'j1', title: 'Install wget', status: 'running', startedAt: 0, quiet: false, interactive: false, lines: [] },
    ]
    mockJobs.open = false
    const { unmount } = render(<JobConsole />)
    await vi.waitFor(() => expect(consoleHeightSignal.value).toBe(40))
    height = 123
    act(() => resize())
    expect(consoleHeightSignal.value).toBe(123)
    unmount()
    await vi.waitFor(() => expect(consoleHeightSignal.value).toBe(0))
    rect.mockRestore()
    vi.unstubAllGlobals()
  })
})
