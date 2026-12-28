// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: Record<string, unknown>) => (o ? `${key}|${Object.values(o).join('|')}` : key),
  }),
}))

const m = vi.hoisted(() => {
  const handlers = new Map<string, (e: { data: unknown }) => void>()
  return {
    handlers,
    api: { tryPlan: vi.fn(), tryCommands: vi.fn(), tryRun: vi.fn(), tryCancel: vi.fn(), getInfo: vi.fn() },
    confirm: vi.fn(),
    uninstall: vi.fn(),
    bump: vi.fn(),
    off: vi.fn(),
  }
})
vi.mock('../lib/api', () => ({ api: m.api }))
vi.mock('@wailsio/runtime', () => ({
  Events: {
    On: (name: string, fn: (e: { data: unknown }) => void) => {
      m.handlers.set(name, fn)
      return m.off
    },
  },
}))
vi.mock('../context/ConfirmContext', () => ({ useConfirm: () => m.confirm }))
vi.mock('../lib/useUninstall', () => ({ useUninstall: () => m.uninstall }))
vi.mock('../context/RefreshSignal', () => ({ bump: m.bump }))

import TryToolDialog from './TryToolDialog'

const plan = (display: string) => ({
  formula: 'jq',
  command: 'jq',
  args: [],
  argv: [],
  display,
  sandboxed: true,
  denyNetwork: true,
})
const emit = (name: string, data: unknown) => act(() => m.handlers.get(name)?.({ data }))
const idOfRun = () => m.api.tryRun.mock.calls[0][0] as string
const onClose = vi.fn()

function show(installed = true) {
  render(<TryToolDialog name="jq" installed={installed} onClose={onClose} />)
}
const planShown = (text: string) => waitFor(() => expect(screen.getByText(text)).toBeTruthy())

beforeEach(() => {
  cleanup()
  vi.resetAllMocks()
  m.handlers.clear()
  m.api.tryPlan.mockImplementation(async (_n: string, cmd: string, args: string, net: boolean) =>
    plan(`brew exec jq ${cmd}|${args}|${net}`)
  )
  m.api.tryCommands.mockResolvedValue({ commands: [], default: '', guessed: false })
  m.api.tryRun.mockResolvedValue(undefined)
  m.api.tryCancel.mockResolvedValue(true)
})
afterEach(cleanup)

describe('before running', () => {
  it('shows the exact command for the default arguments and runs nothing', async () => {
    show()
    await planShown('brew exec jq |--help|false')
    expect(m.api.tryRun).not.toHaveBeenCalled()
    expect((screen.getByLabelText('tryTool.args') as HTMLInputElement).value).toBe('--help')
  })

  it("starts with the command it was opened for, not the formula's default", async () => {
    m.api.tryCommands.mockResolvedValue({ commands: ['jq', 'jqx'], default: 'jq', guessed: false })
    render(<TryToolDialog name="jq" installed command="jqx" onClose={onClose} />)
    await planShown('brew exec jq jqx|--help|false')
    await waitFor(() => expect(m.api.tryCommands).toHaveBeenCalled())
    expect((screen.getByLabelText('tryTool.command') as HTMLInputElement).value).toBe('jqx')
  })

  it('updates the command as fields change, and the newest answer wins', async () => {
    show()
    await planShown('brew exec jq |--help|false')
    fireEvent.input(screen.getByLabelText('tryTool.command'), { target: { value: ' rg ' } })
    fireEvent.input(screen.getByLabelText('tryTool.args'), { target: { value: '--version' } })
    fireEvent.click(screen.getByLabelText('tryTool.allowNetwork'))
    await planShown('brew exec jq rg|--version|true')
  })

  it('says nothing is downloaded for an installed formula and what is kept for another', async () => {
    show(true)
    expect(screen.getByTestId('try-notes').textContent).toContain('tryTool.noteInstalled')
    cleanup()
    show(false)
    expect(screen.getByTestId('try-notes').textContent).toContain('tryTool.noteNotInstalled')
    expect(screen.getByTestId('try-notes').textContent).toContain('tryTool.noteSandbox')
  })

  it('fills in the program the formula provides, not the formula name', async () => {
    m.api.tryCommands.mockResolvedValue({ commands: ['rg'], default: 'rg', guessed: false })
    show()
    await waitFor(() => expect((screen.getByLabelText('tryTool.command') as HTMLInputElement).value).toBe('rg'))
    await planShown('brew exec jq rg|--help|false')
    expect(m.api.tryCommands).toHaveBeenCalledWith('jq')
    // The one program is offered, and a guess is not flagged.
    expect(document.querySelectorAll('datalist option').length).toBe(1)
    expect(screen.queryByText(/tryTool.commandGuess/)).toBeNull()
  })

  it('offers each program when there are several, and uses the one chosen', async () => {
    m.api.tryCommands.mockResolvedValue({ commands: ['http', 'https', 'httpie'], default: 'http', guessed: false })
    show()
    await waitFor(() => expect(document.querySelectorAll('datalist option').length).toBe(3))
    const input = screen.getByLabelText('tryTool.command') as HTMLInputElement
    expect(input.getAttribute('list')).toBeTruthy()
    fireEvent.input(input, { target: { value: 'https' } })
    await planShown('brew exec jq https|--help|false')
  })

  it('does not overwrite what the person typed before the answer came', async () => {
    let answer: (v: unknown) => void = () => {}
    m.api.tryCommands.mockReturnValue(new Promise((r) => (answer = r)))
    show()
    fireEvent.input(screen.getByLabelText('tryTool.command'), { target: { value: 'mine' } })
    await act(async () => answer({ commands: ['rg'], default: 'rg', guessed: false }))
    expect((screen.getByLabelText('tryTool.command') as HTMLInputElement).value).toBe('mine')
  })

  it('says the command is a guess when the programs are not known, and still works if asking fails', async () => {
    m.api.tryCommands.mockResolvedValue({ commands: [], default: 'foo', guessed: true })
    show(false)
    await waitFor(() => expect(screen.getByText(/tryTool.commandGuess/)).toBeTruthy())
    cleanup()
    m.api.tryCommands.mockRejectedValue(new Error('no'))
    show()
    await planShown('brew exec jq |--help|false')
    expect((screen.getByLabelText('tryTool.command') as HTMLInputElement).value).toBe('')
  })

  it('shows why a command is refused and disables Run', async () => {
    m.api.tryPlan.mockRejectedValue(new Error('Error: "./x" isn\'t a command name'))
    show()
    await waitFor(() => expect(screen.getByText(/isn't a command name/)).toBeTruthy())
    expect((screen.getByText('tryTool.run').closest('button') as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('running', () => {
  async function start() {
    show()
    await planShown('brew exec jq |--help|false')
    fireEvent.click(screen.getByText('tryTool.run'))
    await waitFor(() => expect(m.api.tryRun).toHaveBeenCalled())
  }

  it('runs once with what was typed, streams output and reports success', async () => {
    m.api.getInfo.mockResolvedValue({ installed: true })
    await start()
    expect(m.api.tryRun).toHaveBeenCalledTimes(1)
    expect(m.api.tryRun.mock.calls[0].slice(1)).toEqual(['jq', '', '--help', false])
    expect(idOfRun()).toMatch(/^try-[0-9a-f]{24}$/)
    emit('try:output', { id: idOfRun(), line: 'jq - commandline JSON processor', stream: 'stdout' })
    emit('try:output', { id: idOfRun(), line: 'a warning', stream: 'stderr' })
    expect(screen.getByRole('log').textContent).toContain('jq - commandline JSON processor')
    // Stop is offered while it runs, and the fields are locked.
    expect(screen.getByText('tryTool.stop')).toBeTruthy()
    expect((screen.getByLabelText('tryTool.args') as HTMLInputElement).disabled).toBe(true)
    emit('try:done', { id: idOfRun(), success: true, exitCode: 0, wasInstalled: true })
    await waitFor(() => expect(screen.getByText(/tryTool.outcome.ok/)).toBeTruthy())
    expect(screen.getByText('tryTool.run')).toBeTruthy()
    // It was installed already, so nothing is offered for removal.
    expect(screen.queryByText(/tryTool.keptNote/)).toBeNull()
  })

  it("ignores another try's events", async () => {
    await start()
    emit('try:output', { id: 'someone-else', line: 'not mine', stream: 'stdout' })
    emit('try:done', { id: 'someone-else', success: true, exitCode: 0, wasInstalled: true })
    expect(screen.getByRole('log').textContent).not.toContain('not mine')
    expect(screen.getByText('tryTool.stop')).toBeTruthy()
  })

  it('stops a running try on Stop', async () => {
    await start()
    fireEvent.click(screen.getByText('tryTool.stop'))
    expect(m.api.tryCancel).toHaveBeenCalledWith(idOfRun())
    emit('try:done', { id: idOfRun(), success: false, exitCode: -1, wasInstalled: true, stopped: true })
    await waitFor(() => expect(screen.getByText(/tryTool.outcome.stopped/)).toBeTruthy())
  })

  it('kills a running try when the panel closes, and not when nothing runs', async () => {
    show()
    await planShown('brew exec jq |--help|false')
    fireEvent.click(screen.getAllByText('common.close')[0])
    expect(m.api.tryCancel).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByText('tryTool.run'))
    await waitFor(() => expect(m.api.tryRun).toHaveBeenCalled())
    fireEvent.click(screen.getAllByText('common.close')[0])
    expect(m.api.tryCancel).toHaveBeenCalledWith(idOfRun())
  })

  it('kills a running try when the panel is removed', async () => {
    await start()
    cleanup()
    await waitFor(() => expect(m.api.tryCancel).toHaveBeenCalledWith(idOfRun()))
    expect(m.off).toHaveBeenCalled()
  })

  it('shows an error when it could not start, and lets the person try again', async () => {
    m.api.tryRun.mockRejectedValueOnce(new Error('Error: a try is already running'))
    await start()
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('a try is already running'))
    expect(screen.getByText('tryTool.run')).toBeTruthy()
  })

  it('explains a command that was not found, and a try that ran too long or printed too much', async () => {
    await start()
    emit('try:done', { id: idOfRun(), success: false, exitCode: 127, wasInstalled: true })
    await waitFor(() => expect(screen.getByText('tryTool.notFoundHint')).toBeTruthy())
    expect(screen.getByText(/tryTool.outcome.notFound/)).toBeTruthy()
  })

  it('labels each other ending', async () => {
    for (const [extra, key] of [
      [{ timedOut: true }, 'timedOut'],
      [{ truncated: true }, 'tooMuch'],
      [{ exitCode: 2 }, 'failed'],
      [{ dryRun: true, success: true }, 'dryRun'],
    ] as const) {
      cleanup()
      vi.clearAllMocks()
      await start()
      emit('try:done', { id: idOfRun(), success: false, exitCode: 1, wasInstalled: true, ...extra })
      await waitFor(() => expect(screen.getByText(new RegExp(`tryTool.outcome.${key}`))).toBeTruthy())
    }
  })
})

describe('a formula that was not installed', () => {
  async function runAndFinish() {
    show(false)
    await planShown('brew exec jq |--help|false')
    fireEvent.click(screen.getByText('tryTool.run'))
    await waitFor(() => expect(m.api.tryRun).toHaveBeenCalled())
    emit('try:done', { id: idOfRun(), success: true, exitCode: 0, wasInstalled: false })
  }

  it('says it is still installed and offers to remove it, after asking', async () => {
    m.api.getInfo.mockResolvedValueOnce({ installed: true }).mockResolvedValueOnce({ installed: false })
    m.confirm.mockResolvedValue({ ok: true, checked: [] })
    m.uninstall.mockResolvedValue(false)
    await runAndFinish()
    await waitFor(() => expect(screen.getByText(/tryTool.keptNote/)).toBeTruthy())
    expect(m.bump).toHaveBeenCalled()
    fireEvent.click(screen.getByText(/tryTool.remove/))
    await waitFor(() => expect(m.uninstall).toHaveBeenCalled())
    expect(m.uninstall.mock.calls[0][0]).toEqual({ name: 'jq', isCask: false, zap: false, force: false })
    await waitFor(() => expect(screen.getByText(/tryTool.removed/)).toBeTruthy())
    expect(screen.queryByText(/tryTool.keptNote/)).toBeNull()
  })

  it('removes nothing when the person says no', async () => {
    m.api.getInfo.mockResolvedValue({ installed: true })
    m.confirm.mockResolvedValue({ ok: false, checked: [] })
    await runAndFinish()
    await waitFor(() => expect(screen.getByText(/tryTool.keptNote/)).toBeTruthy())
    fireEvent.click(screen.getByText(/tryTool.remove/))
    await waitFor(() => expect(m.confirm).toHaveBeenCalled())
    expect(m.uninstall).not.toHaveBeenCalled()
  })

  it('offers nothing when the install did not happen', async () => {
    m.api.getInfo.mockResolvedValue({ installed: false })
    await runAndFinish()
    await waitFor(() => expect(m.bump).toHaveBeenCalled())
    expect(screen.queryByText(/tryTool.keptNote/)).toBeNull()
  })

  it('offers nothing in a dry run', async () => {
    show(false)
    await planShown('brew exec jq |--help|false')
    fireEvent.click(screen.getByText('tryTool.run'))
    await waitFor(() => expect(m.api.tryRun).toHaveBeenCalled())
    emit('try:done', { id: idOfRun(), success: true, exitCode: 0, wasInstalled: true, dryRun: true })
    await waitFor(() => expect(screen.getByText(/tryTool.outcome.dryRun/)).toBeTruthy())
    expect(m.api.getInfo).not.toHaveBeenCalled()
  })
})
