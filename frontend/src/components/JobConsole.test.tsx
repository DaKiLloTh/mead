// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: Record<string, string>) => (key === 'failExplain.retryTitle' ? `${key} ${o?.title}` : key),
  }),
}))

const mockJobs = vi.hoisted(() => ({
  value: [] as unknown[],
  open: false,
  cancel: vi.fn(),
  runNext: vi.fn(),
  runAction: vi.fn(),
  confirm: vi.fn(async (..._args: unknown[]) => ({ ok: true, checked: [] as boolean[] })),
}))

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
      activeCount: mockJobs.value.filter((j) => (j as { status: string }).status === 'running').length,
      queuedCount: mockJobs.value.filter((j) => (j as { status: string }).status === 'queued').length,
      consoleOpen: mockJobs.open,
      setConsoleOpen: vi.fn(),
      selectedJobId: null,
      setSelectedJobId: vi.fn(),
      cancelJob: mockJobs.cancel,
      runJobNext: mockJobs.runNext,
      clearFinishedJobs: vi.fn(),
      runAction: mockJobs.runAction,
    }),
  }
})

const diagnostics = vi.hoisted(() => vi.fn())
vi.mock('../context/ConfirmContext', () => ({ useConfirm: () => mockJobs.confirm }))

vi.mock('../lib/api', () => ({ api: { sendJobInput: vi.fn(), gistLogs: vi.fn(), diagnostics } }))

import JobConsole from './JobConsole'
import { attachedSignal, chatDraftSignal, chatEnabledSignal, resetChatForTests } from '../context/AssistantChatSignal'
import { consoleHeightSignal } from '../context/ConsoleHeightSignal'

afterEach(cleanup)

describe('JobConsole', () => {
  it('renders without crashing when there are no jobs', () => {
    expect(() => render(<JobConsole />)).not.toThrow()
  })

  it('is a named landmark, and sets flags in a job title in the mono font', () => {
    mockJobs.open = false
    mockJobs.value = [
      {
        id: 'j9',
        title: 'Install ripgrep-all (--build-from-source)',
        status: 'running',
        startedAt: 0,
        quiet: false,
        interactive: false,
        lines: [],
      },
    ]
    const { container } = render(<JobConsole />)
    expect(screen.getByRole('region', { name: 'jobConsole.activity' })).toBeTruthy()
    expect(container.querySelector('code.font-mono')?.textContent).toBe('--build-from-source')
    mockJobs.value = []
  })

  it('says why a quiet running job is waiting, and only while it is running', () => {
    const job = {
      id: 'j1',
      title: 'Upgrade some-app',
      status: 'running',
      startedAt: 0,
      quiet: false,
      interactive: false,
      lines: [{ stream: 'stdout', text: '==> Fetching downloads for: some-app' }],
      waiting: 'diskImage',
    }
    mockJobs.open = true
    mockJobs.value = [job]
    const { container, unmount } = render(<JobConsole />)
    const note = screen.getByRole('status')
    expect(note.textContent).toContain('jobConsole.waitDiskImage')
    expect(note.getAttribute('data-waiting')).toBe('diskImage')
    unmount()

    mockJobs.value = [{ ...job, waiting: 'diskImageStuck' }]
    render(<JobConsole />)
    expect(screen.getByRole('status').textContent).toContain('jobConsole.waitDiskImageStuck')
    cleanup()

    mockJobs.value = [{ ...job, waiting: 'password' }]
    render(<JobConsole />)
    expect(screen.getByRole('status').textContent).toContain('jobConsole.waitPassword')
    cleanup()

    mockJobs.value = [{ ...job, waiting: undefined }]
    render(<JobConsole />)
    expect(screen.queryByRole('status')).toBeNull()
    cleanup()

    mockJobs.value = [{ ...job, status: 'error', endedAt: 1, waiting: 'diskImage' }]
    const again = render(<JobConsole />)
    expect(again.container.querySelector('[data-waiting]')).toBeNull()
    expect(container).toBeTruthy()
  })

  it('shows a queued job as waiting, with its place, Run next and Cancel', () => {
    const queued = (id: string, position: number) => ({
      id,
      title: 'Install ' + id,
      status: 'queued',
      position,
      waitingFor: 'Install a',
      startedAt: 0,
      quiet: false,
      interactive: false,
      lines: [],
    })
    mockJobs.cancel.mockClear()
    mockJobs.runNext.mockClear()
    mockJobs.open = true
    mockJobs.value = [{ ...queued('a', 0), status: 'running', position: undefined }, queued('b', 1), queued('c', 2)]
    const { container } = render(<JobConsole />)
    // The header counts running and waiting jobs apart.
    expect(container.textContent).toContain('jobConsole.running')
    expect(container.textContent).toContain('jobConsole.waitingCount')
    // The last job is selected: second in line, so it can jump the queue.
    expect(container.textContent).toContain('jobConsole.waitingFor')
    expect(container.querySelector('[data-queue-position="2"]')!.textContent).toBe('jobConsole.jobsAhead')
    expect(container.textContent).toContain('jobConsole.queuedOutput')
    expect(screen.getAllByRole('img', { name: 'jobConsole.queuedStatus' }).length).toBe(3)
    fireEvent.click(screen.getByRole('button', { name: 'jobConsole.runNext' }))
    expect(mockJobs.runNext).toHaveBeenCalledWith('c')
    fireEvent.click(screen.getByRole('button', { name: 'jobConsole.cancel' }))
    expect(mockJobs.cancel).toHaveBeenCalledWith('c')
    // The close button stays away while anything is still waiting.
    expect(screen.queryByLabelText('jobConsole.closeTooltip')).toBeNull()
    cleanup()

    // Next in line has nowhere to jump to.
    mockJobs.value = [queued('b', 1)]
    const next = render(<JobConsole />)
    expect(next.container.querySelector('[data-queue-position="1"]')!.textContent).toBe('jobConsole.queueNext')
    expect(screen.queryByRole('button', { name: 'jobConsole.runNext' })).toBeNull()
    expect(screen.getByRole('button', { name: 'jobConsole.cancel' })).toBeTruthy()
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
    expect(err.className).toContain('console-error')
    expect(out.className).not.toContain('console-error')
    const close = screen.getByLabelText('jobConsole.closeTooltip')
    expect(close.querySelector('svg')).toBeTruthy()
    expect(close.textContent).toBe('')
    const header = container.querySelector('[aria-expanded="true"]')!
    expect(header.querySelector('svg')).toBeTruthy()
    expect(header.textContent).not.toMatch(/[▾▴]/)
  })

  it('offers Ask Meadow on a failed job with its last lines, only while Meadow is on', () => {
    const failed = {
      id: 'j2',
      title: 'Upgrade wget',
      status: 'error',
      exitCode: 1,
      startedAt: 0,
      endedAt: 1,
      quiet: false,
      interactive: false,
      lines: [{ stream: 'stderr', text: 'Error: no space left' }],
    }
    mockJobs.value = [failed]
    mockJobs.open = true
    resetChatForTests()
    const off = render(<JobConsole />)
    expect(screen.queryByRole('button', { name: /assistant.ask/ })).toBeNull()
    off.unmount()
    chatEnabledSignal.value = true
    render(<JobConsole />)
    fireEvent.click(screen.getByRole('button', { name: /assistant.ask/ }))
    expect(chatDraftSignal.value).toBe('assistant.askJob')
    expect(attachedSignal.value?.detail).toContain('Error: no space left')
    cleanup()
    resetChatForTests()
    mockJobs.value = [{ ...failed, status: 'success' }]
    chatEnabledSignal.value = true
    render(<JobConsole />)
    expect(screen.queryByRole('button', { name: /assistant.ask/ })).toBeNull()
    resetChatForTests()
  })

  it('offers Copy diagnostics on a failed job only, for that job', async () => {
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.setAttribute('open', '')
    }
    diagnostics.mockResolvedValue({
      text: 'the report',
      issueUrl: 'https://github.com/Homebrew/brew/issues/new/choose',
    })
    const failed = {
      id: 'j2',
      title: 'Upgrade wget',
      status: 'error',
      exitCode: 1,
      startedAt: 0,
      endedAt: 1,
      quiet: false,
      interactive: false,
      lines: [{ stream: 'stderr', text: 'Error: no space left' }],
    }
    mockJobs.open = true
    mockJobs.value = [{ ...failed, status: 'success' }]
    const ok = render(<JobConsole />)
    expect(screen.queryByRole('button', { name: /diagnostics.button/ })).toBeNull()
    ok.unmount()
    mockJobs.value = [failed]
    render(<JobConsole />)
    fireEvent.click(screen.getByRole('button', { name: /diagnostics.button/ }))
    expect((await screen.findByTestId('diagnostics-text')).textContent).toBe('the report')
    expect(diagnostics).toHaveBeenCalledExactlyOnceWith('j2')
  })

  it('exposes the output as a log and gives every job state a text label, not only a colour', () => {
    const base = { startedAt: 0, endedAt: 1, quiet: false, interactive: false, lines: [] }
    mockJobs.value = [
      { ...base, id: 'a', title: 'Install a', status: 'success' },
      { ...base, id: 'b', title: 'Install b', status: 'error', exitCode: 1 },
      { ...base, id: 'c', title: 'Install c', status: 'running' },
    ]
    mockJobs.open = true
    const { container } = render(<JobConsole />)
    expect(screen.getByRole('log', { name: 'jobConsole.outputLabel' })).toBeTruthy()
    expect(screen.getAllByRole('img', { name: 'jobConsole.statusSuccess' }).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('img', { name: 'jobConsole.statusFailed' }).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('img', { name: 'jobConsole.runningStatus' }).length).toBeGreaterThan(0)
    expect(container.querySelector('.status-error, .status-success')).toBeNull()
  })

  it('sizes the console in rem so it follows the text size setting', () => {
    mockJobs.value = [
      { id: 'j1', title: 'Install wget', status: 'running', startedAt: 0, quiet: false, interactive: false, lines: [] },
    ]
    mockJobs.open = false
    const { container } = render(<JobConsole />)
    expect((container.firstElementChild as HTMLElement).style.height).toBe('2.5rem')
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

describe('JobConsole progress and explanations', () => {
  const failed = (extra: Record<string, unknown> = {}) => ({
    id: 'f1',
    title: 'Upgrade firefox',
    status: 'error',
    exitCode: 1,
    startedAt: 0,
    endedAt: 1000,
    quiet: false,
    interactive: false,
    lines: [{ stream: 'stderr', text: 'Operation not permitted' }],
    explanation: { kind: 'appManagement', summary: 's', cause: 'c', nextStep: 'n', action: 'openPrivacy', retry: true },
    retry: async () => 'new-id',
    ...extra,
  })

  afterEach(() => {
    mockJobs.value = []
    mockJobs.runAction.mockClear()
    mockJobs.confirm.mockClear()
  })

  it('shows What went wrong on a failed job, and nothing on a cancelled or successful one', () => {
    mockJobs.open = true
    mockJobs.value = [failed()]
    const { unmount } = render(<JobConsole />)
    expect(screen.getByRole('region', { name: 'failExplain.heading' }).getAttribute('data-kind')).toBe('appManagement')
    unmount()
    for (const status of ['cancelled', 'success']) {
      mockJobs.value = [failed({ status })]
      const r = render(<JobConsole />)
      expect(screen.queryByRole('region', { name: 'failExplain.heading' })).toBeNull()
      r.unmount()
    }
    mockJobs.value = [failed({ explanation: undefined })]
    render(<JobConsole />)
    expect(screen.queryByRole('region', { name: 'failExplain.heading' })).toBeNull()
  })

  it('asks before it retries, then runs the same action through the queue', async () => {
    const job = failed()
    mockJobs.open = true
    mockJobs.value = [job]
    render(<JobConsole />)
    fireEvent.click(screen.getByRole('button', { name: /failExplain.retry/ }))
    await vi.waitFor(() => expect(mockJobs.runAction).toHaveBeenCalledWith(job.retry))
    expect(mockJobs.confirm).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'failExplain.retryTitle Upgrade firefox', confirmLabel: 'failExplain.retry' })
    )
  })

  it('does not retry when the confirm is declined, and offers no Retry for a job that cannot be re-run', async () => {
    mockJobs.open = true
    mockJobs.value = [failed()]
    mockJobs.confirm.mockResolvedValueOnce({ ok: false, checked: [] })
    const { unmount } = render(<JobConsole />)
    fireEvent.click(screen.getByRole('button', { name: /failExplain.retry/ }))
    await vi.waitFor(() => expect(mockJobs.confirm).toHaveBeenCalled())
    await Promise.resolve()
    expect(mockJobs.runAction).not.toHaveBeenCalled()
    unmount()
    mockJobs.value = [failed({ retry: undefined })]
    render(<JobConsole />)
    expect(screen.queryByRole('button', { name: /failExplain.retry/ })).toBeNull()
  })

  it('shows the progress strip on a running job and the step in the collapsed bar', () => {
    const running = {
      id: 'r1',
      title: 'Upgrade all',
      status: 'running',
      startedAt: Date.now(),
      quiet: false,
      interactive: false,
      lines: [],
      progress: { step: 'downloading', package: 'ripgrep', percent: 30 },
    }
    mockJobs.open = true
    mockJobs.value = [running]
    const { unmount } = render(<JobConsole />)
    expect(screen.getByRole('group', { name: 'jobProgress.label' })).toBeTruthy()
    unmount()
    mockJobs.open = false
    render(<JobConsole />)
    expect(screen.getByTestId('collapsed-step').textContent).toBe('jobProgress.steps.downloading')
    expect(screen.queryByRole('group', { name: 'jobProgress.label' })).toBeNull()
  })

  it('shows no strip for a running job brew has said nothing about', () => {
    mockJobs.open = true
    mockJobs.value = [
      { id: 'r2', title: 'Upgrade x', status: 'running', startedAt: 0, quiet: false, interactive: false, lines: [] },
    ]
    render(<JobConsole />)
    expect(screen.queryByRole('group', { name: 'jobProgress.label' })).toBeNull()
    expect(screen.queryByTestId('collapsed-step')).toBeNull()
  })
})
