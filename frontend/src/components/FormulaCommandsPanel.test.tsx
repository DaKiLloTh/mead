// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => [key, ...Object.values(opts ?? {})].join(':'),
  }),
}))
const m = vi.hoisted(() => ({
  api: { formulaCommands: vi.fn(), openCommandInTerminal: vi.fn(), copyText: vi.fn() },
  notify: vi.fn(),
}))
vi.mock('../lib/api', () => ({ api: m.api }))
vi.mock('../context/JobsContext', () => ({ useJobs: () => ({ notify: m.notify }) }))

import FormulaCommandsPanel, { COMMANDS_SHOWN, inShowOrder } from './FormulaCommandsPanel'

const cmd = (name: string, over = {}) => ({
  name,
  path: `/opt/homebrew/opt/x/bin/${name}`,
  onPath: true,
  line: name,
  ...over,
})
const found = (over = {}) => ({ installed: true, commands: [cmd('rg')], kegOnly: false, isService: false, ...over })

beforeEach(() => {
  cleanup()
  vi.resetAllMocks()
  m.api.openCommandInTerminal.mockResolvedValue(undefined)
  m.api.copyText.mockResolvedValue(true)
})
afterEach(cleanup)

it('lists each command with Copy, Type in Terminal and Try it', async () => {
  m.api.formulaCommands.mockResolvedValue(found({ commands: [cmd('rg'), cmd('rga')] }))
  const view = render(<FormulaCommandsPanel name="ripgrep" onTry={vi.fn()} />)
  await view.findByText('rga')
  expect(m.api.formulaCommands).toHaveBeenCalledWith('ripgrep')
  expect(view.getAllByText('setup.copy')).toHaveLength(2)
  expect(view.getAllByText('packageDetail.commandsTerminal')).toHaveLength(2)
  expect(view.getAllByText('tryTool.tryIt')).toHaveLength(2)
  // It says the command is typed and not run.
  view.getByText('packageDetail.commandsTyped')
})

it('copies the line to type', async () => {
  m.api.formulaCommands.mockResolvedValue(found())
  const view = render(<FormulaCommandsPanel name="ripgrep" onTry={vi.fn()} />)
  fireEvent.click(await view.findByLabelText('packageDetail.commandsCopyLabel:rg'))
  await waitFor(() => expect(m.api.copyText).toHaveBeenCalledWith('rg'))
  await view.findByText('setup.copied')
})

it('types the command in Terminal by name, without running it', async () => {
  m.api.formulaCommands.mockResolvedValue(found())
  const view = render(<FormulaCommandsPanel name="ripgrep" onTry={vi.fn()} />)
  fireEvent.click(await view.findByLabelText('packageDetail.commandsTerminal: rg'))
  await waitFor(() => expect(m.api.openCommandInTerminal).toHaveBeenCalledExactlyOnceWith('ripgrep', 'rg'))
  expect(m.notify).not.toHaveBeenCalled()
})

it('says when Terminal could not be opened', async () => {
  m.api.formulaCommands.mockResolvedValue(found())
  m.api.openCommandInTerminal.mockRejectedValue('no Terminal')
  const view = render(<FormulaCommandsPanel name="ripgrep" onTry={vi.fn()} />)
  fireEvent.click(await view.findByLabelText('packageDetail.commandsTerminal: rg'))
  await waitFor(() => expect(m.notify).toHaveBeenCalledWith('error', 'packageDetail.commandsTerminalError:no Terminal'))
})

it('opens Try it on the command chosen', async () => {
  m.api.formulaCommands.mockResolvedValue(found({ commands: [cmd('rg'), cmd('rga')] }))
  const onTry = vi.fn()
  const view = render(<FormulaCommandsPanel name="ripgrep" onTry={onTry} />)
  fireEvent.click(await view.findByLabelText('tryTool.tryIt: rga'))
  expect(onTry).toHaveBeenCalledExactlyOnceWith('rga')
})

it('shows the full path and a note for a keg-only formula', async () => {
  const path = '/opt/homebrew/opt/libpq/bin/psql'
  m.api.formulaCommands.mockResolvedValue(
    found({ kegOnly: true, commands: [cmd('psql', { onPath: false, line: path, path })] })
  )
  const view = render(<FormulaCommandsPanel name="libpq" onTry={vi.fn()} />)
  await view.findByText(path)
  view.getByText('packageDetail.commandsNotOnPath')
  view.getByText('packageDetail.commandsKegOnly')
})

it('points to Services for a service, with no Terminal or Try it', async () => {
  m.api.formulaCommands.mockResolvedValue(found({ isService: true }))
  const view = render(<FormulaCommandsPanel name="redis" onTry={vi.fn()} />)
  await view.findByText('rg')
  view.getByText('packageDetail.commandsService')
  expect(view.queryByText('packageDetail.commandsTerminal')).toBeNull()
  expect(view.queryByText('tryTool.tryIt')).toBeNull()
  expect(view.queryByText('packageDetail.commandsTyped')).toBeNull()
  view.getByText('setup.copy')
})

it('shows nothing for a formula without commands, or when they cannot be read', async () => {
  m.api.formulaCommands.mockResolvedValue(found({ commands: [] }))
  const view = render(<FormulaCommandsPanel name="openssl" onTry={vi.fn()} />)
  await waitFor(() => expect(m.api.formulaCommands).toHaveBeenCalled())
  expect(view.container.textContent).toBe('')
  cleanup()
  m.api.formulaCommands.mockRejectedValue('no brew')
  const again = render(<FormulaCommandsPanel name="openssl" onTry={vi.fn()} />)
  await waitFor(() => expect(m.api.formulaCommands).toHaveBeenCalledTimes(2))
  expect(again.container.textContent).toBe('')
})

const many = (n: number) => Array.from({ length: n }, (_, i) => cmd(`tool-${String(i).padStart(2, '0')}`))

it('shows a few of many commands, the one named like the formula first, until asked', async () => {
  m.api.formulaCommands.mockResolvedValue(found({ commands: [...many(12), cmd('ffmpeg')] }))
  const view = render(<FormulaCommandsPanel name="ffmpeg" onTry={vi.fn()} />)
  await view.findByText('ffmpeg')
  const names = view.container.querySelectorAll('li code')
  expect(names).toHaveLength(COMMANDS_SHOWN)
  expect(names[0].textContent).toBe('ffmpeg')
  fireEvent.click(view.getByText('packageDetail.commandsShowAll:13'))
  expect(view.container.querySelectorAll('li code')).toHaveLength(13)
  fireEvent.click(view.getByText('packageDetail.commandsShowFewer'))
  expect(view.container.querySelectorAll('li code')).toHaveLength(COMMANDS_SHOWN)
})

it('has no show all button when everything fits', async () => {
  m.api.formulaCommands.mockResolvedValue(found({ commands: many(COMMANDS_SHOWN) }))
  const view = render(<FormulaCommandsPanel name="x" onTry={vi.fn()} />)
  await view.findByText('tool-00')
  expect(view.queryByText(/commandsShowAll/)).toBeNull()
})

it('puts a versioned formula own command first', () => {
  const list = [cmd('a'), cmd('python3'), cmd('b')]
  expect(inShowOrder(list, 'homebrew/core/python@3.14').map((c) => c.name)).toEqual(['a', 'python3', 'b'])
  expect(inShowOrder(list, 'python3').map((c) => c.name)).toEqual(['python3', 'a', 'b'])
  expect(inShowOrder(list, 'tool@2').map((c) => c.name)).toEqual(['a', 'python3', 'b'])
})
