import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, fn, waitFor } from 'storybook/test'
import TryToolDialog from './TryToolDialog'
import { expectNoA11yViolations } from '../test/axe'

const meta: Meta<typeof TryToolDialog> = {
  title: 'Components/TryToolDialog',
  component: TryToolDialog,
  args: { name: 'jq', installed: true, onClose: fn() },
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof TryToolDialog>

/** Sends an event the way Go does. */
function send(name: string, data: unknown) {
  ;(window as unknown as { _wails: { dispatchWailsEvent: (e: unknown) => void } })._wails.dispatchWailsEvent({
    name,
    data,
  })
}

/** A backend whose TryRun answers with these events, in order. */
function running(events: (id: string) => [string, unknown][]) {
  return {
    'app.App.TryRun': (...args: unknown[]) => {
      const id = args[0] as string
      setTimeout(() => events(id).forEach(([name, data]) => send(name, data)), 20)
    },
  }
}

/** The dialog fades in, so wait until it can be used and axe reads settled colours. */
async function shown(canvas: { findByLabelText: (n: string) => Promise<HTMLElement> }) {
  const args = await canvas.findByLabelText('Arguments')
  await waitFor(() => {
    expect(getComputedStyle(args.closest('dialog')!).opacity).toBe('1')
    expect(getComputedStyle(args.closest('.modal-box')!).opacity).toBe('1')
  })
}

export const Installed: Story = {
  play: async ({ canvas, canvasElement }) => {
    await shown(canvas)
    await expect(await canvas.findByRole('dialog', { name: 'Try jq' })).toBeVisible()
    await expect(canvas.getByText('jq is already installed, so nothing is downloaded.')).toBeVisible()
    await expect(canvas.getByLabelText('Arguments')).toHaveValue('--help')
    // The exact command is shown before anything runs.
    await waitFor(() => expect(canvas.getByText(/brew exec --formulae=jq .*--deny-network -- jq --help/)).toBeVisible())
    await expect(canvas.queryByRole('log')).toBeNull()
    await expectNoA11yViolations(canvasElement)
  },
}

/** brew exec installs it first and leaves it installed: the note says so before Run. */
export const NotInstalled: Story = {
  args: { name: 'ripgrep', installed: false },
  play: async ({ canvas, canvasElement }) => {
    await shown(canvas)
    await expect(canvas.getByText(/ripgrep isn't installed\. Run uses brew exec/)).toBeVisible()
    await expect(canvas.getByText(/along with the dependencies it's missing, and leaves them installed/)).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

/** Typing changes the command that will run, and allowing the network drops the flag. */
export const EditingArguments: Story = {
  play: async ({ canvas, userEvent }) => {
    await shown(canvas)
    const args = canvas.getByLabelText('Arguments')
    await userEvent.clear(args)
    await userEvent.type(args, '--version')
    await userEvent.type(canvas.getByLabelText('Command'), 'jq')
    await waitFor(() => expect(canvas.getByText(/--deny-network -- jq --version/)).toBeVisible())
    await userEvent.click(canvas.getByLabelText('Allow the command to use the network'))
    await waitFor(() => expect(canvas.getByText(/-- jq --version/).textContent).not.toContain('--deny-network'))
  },
}

export const RefusedCommand: Story = {
  play: async ({ canvas, userEvent }) => {
    await shown(canvas)
    await userEvent.type(canvas.getByLabelText('Command'), './evil')
    await expect(await canvas.findByText(/isn't a command name/)).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Run' })).toBeDisabled()
  },
}

export const Streaming: Story = {
  parameters: {
    backend: running((id) => [
      ['try:output', { id, line: 'jq - commandline JSON processor [version 1.7.1]', stream: 'stdout' }],
      ['try:output', { id, line: 'Usage:\tjq [OPTIONS] FILTER [FILES...]', stream: 'stdout' }],
      ['try:output', { id, line: 'a warning on stderr', stream: 'stderr' }],
    ]),
  },
  play: async ({ canvas, userEvent }) => {
    await shown(canvas)
    await userEvent.click(await canvas.findByRole('button', { name: 'Run' }))
    const log = await canvas.findByRole('log', { name: 'Output' })
    await waitFor(() => expect(log).toHaveTextContent('Usage:'))
    // It is still running: Stop is offered and the fields are locked.
    await expect(canvas.getByRole('button', { name: 'Stop' })).toBeVisible()
    await expect(canvas.getByLabelText('Arguments')).toBeDisabled()
  },
}

export const Finished: Story = {
  parameters: {
    backend: running((id) => [
      ['try:output', { id, line: 'jq-1.7.1', stream: 'stdout' }],
      ['try:done', { id, success: true, exitCode: 0, wasInstalled: true }],
    ]),
  },
  play: async ({ canvas, canvasElement, userEvent }) => {
    await shown(canvas)
    await userEvent.click(await canvas.findByRole('button', { name: 'Run' }))
    await expect(await canvas.findByText('Finished.')).toBeVisible()
    await expect(canvas.getByRole('log')).toHaveTextContent('jq-1.7.1')
    await expect(canvas.getByRole('button', { name: 'Run' })).toBeEnabled()
    await expectNoA11yViolations(canvasElement)
  },
}

/** Long lines wrap and long output scrolls inside the panel, not the page. */
export const LongOutput: Story = {
  parameters: {
    backend: running((id) => [
      ...Array.from({ length: 80 }, (_, i): [string, unknown] => [
        'try:output',
        { id, line: `line ${i} ` + 'x'.repeat(i % 7 === 0 ? 300 : 20), stream: 'stdout' },
      ]),
      ['try:done', { id, success: true, exitCode: 0, wasInstalled: true }],
    ]),
  },
  play: async ({ canvas, userEvent }) => {
    await shown(canvas)
    await userEvent.click(await canvas.findByRole('button', { name: 'Run' }))
    const log = await canvas.findByRole('log')
    await waitFor(() => expect(log).toHaveTextContent('line 79'))
    await expect(log.scrollHeight).toBeGreaterThan(log.clientHeight)
    // It follows the newest line.
    await waitFor(() => expect(log.scrollTop).toBeGreaterThan(0))
  },
}

export const CommandNotFound: Story = {
  args: { name: 'ripgrep' },
  parameters: {
    backend: running((id) => [
      ['try:output', { id, line: 'brew: command not found: ripgrep', stream: 'stderr' }],
      ['try:done', { id, success: false, exitCode: 127, wasInstalled: true }],
    ]),
  },
  play: async ({ canvas, userEvent }) => {
    await shown(canvas)
    await userEvent.click(await canvas.findByRole('button', { name: 'Run' }))
    await expect(await canvas.findByText('ripgrep wasn’t found in the formula.'.replace('’', "'"))).toBeVisible()
    await expect(canvas.getByText(/such as rg for ripgrep\.$/)).toBeVisible()
  },
}

export const TimedOut: Story = {
  parameters: {
    backend: running((id) => [['try:done', { id, success: false, exitCode: -1, wasInstalled: true, timedOut: true }]]),
  },
  play: async ({ canvas, userEvent }) => {
    await shown(canvas)
    await userEvent.click(await canvas.findByRole('button', { name: 'Run' }))
    await expect(await canvas.findByText('Stopped because it took too long.')).toBeVisible()
  },
}

/** It was installed to run it, so the panel says it's still there and offers to remove it. */
export const KeptInstalled: Story = {
  args: { name: 'jq', installed: false },
  parameters: {
    backend: {
      ...running((id) => [
        ['try:output', { id, line: '==> Installing jq', stream: 'stdout' }],
        ['try:done', { id, success: true, exitCode: 0, wasInstalled: false }],
      ]),
      'app.App.GetInfo': () => ({ name: 'jq', installed: true, isCask: false }),
    },
  },
  play: async ({ canvas, canvasElement, userEvent }) => {
    await shown(canvas)
    await userEvent.click(await canvas.findByRole('button', { name: 'Run' }))
    await expect(await canvas.findByText(/jq was installed to run this, and it's still installed/)).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Uninstall jq' })).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}
