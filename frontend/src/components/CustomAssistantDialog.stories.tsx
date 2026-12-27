import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, fn, userEvent, waitFor } from 'storybook/test'
import CustomAssistantDialog from './CustomAssistantDialog'
import { fails } from '../../.storybook/mocks/wailsApi'
import { expectNoA11yViolations } from '../test/axe'

const ok = { ok: true, reason: '', name: 'Fake Agent', detail: '' }
const failed = (reason: string, detail = '') => ({ ok: false, reason, name: '', detail })
const mine = {
  id: 'custom-mine',
  name: 'Mine',
  command: '/opt/homebrew/bin/mine',
  args: ['--acp'],
  env: { MINE_MODE: 'chat' },
}

const meta: Meta<typeof CustomAssistantDialog> = {
  title: 'Components/CustomAssistantDialog',
  component: CustomAssistantDialog,
  args: { agent: null, onClose: fn(), onSaved: fn() },
  parameters: {
    backend: {
      'app.App.PickAssistantProgram': () => '/Users/me/bin/my-agent',
      'app.App.CheckAssistant': () => ok,
      'app.App.SaveAssistant': () => ({ saved: true, id: 'custom-my-agent', check: ok }),
    },
  },
}
export default meta

type Story = StoryObj<typeof CustomAssistantDialog>

/** The dialog fades in, so wait until it can be used. */
async function shown(canvas: { findByLabelText: (n: string) => Promise<HTMLElement> }) {
  const program = await canvas.findByLabelText('Program')
  await waitFor(() => expect(program).toBeVisible())
  // And finished fading: axe reads colours mid-fade.
  const box = program.closest('.modal-box') as HTMLElement
  await waitFor(() => {
    expect(getComputedStyle(program.closest('dialog')!).opacity).toBe('1')
    expect(getComputedStyle(box).opacity).toBe('1')
  })
}

/** Fills the form the way a user would, without relying on tab order. */
async function fill(canvas: { findByLabelText: (n: string) => Promise<HTMLElement> }, name = 'My agent') {
  await shown(canvas)
  await userEvent.type(await canvas.findByLabelText('Name'), name)
  await userEvent.type(await canvas.findByLabelText('Program'), '/Users/me/bin/my-agent')
  await userEvent.type(await canvas.findByLabelText('Arguments'), '--acp')
}

export const Adding: Story = {
  play: async ({ canvas, canvasElement }) => {
    await shown(canvas)
    await expect(await canvas.findByRole('dialog', { name: 'Add an assistant' })).toBeVisible()
    await expect(await canvas.findByLabelText('Program')).toBeVisible()
    await expect(canvas.getByText(/Environment variables/)).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

export const ChoosesAFile: Story = {
  play: async ({ canvas }) => {
    await shown(canvas)
    await userEvent.click(await canvas.findByRole('button', { name: 'Choose...' }))
    await waitFor(() => expect(canvas.getByLabelText('Program')).toHaveValue('/Users/me/bin/my-agent'))
    await expect(canvas.getByLabelText('Name')).toHaveValue('my-agent')
  },
}

export const Editing: Story = {
  args: { agent: mine },
  play: async ({ canvas, canvasElement }) => {
    await shown(canvas)
    await expect(await canvas.findByRole('dialog', { name: 'Edit Mine' })).toBeVisible()
    await expect(await canvas.findByLabelText('Arguments')).toHaveValue('--acp')
    await expect(canvas.getByLabelText('Environment variables (optional)')).toHaveValue('MINE_MODE=chat')
    await expectNoA11yViolations(canvasElement)
  },
}

export const Works: Story = {
  play: async ({ canvas, canvasElement }) => {
    await fill(canvas)
    await userEvent.click(canvas.getByRole('button', { name: 'Check only' }))
    await expect(await canvas.findByText('Fake Agent works. It started and answered.')).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

export const Saves: Story = {
  play: async ({ canvas, args }) => {
    await fill(canvas)
    await userEvent.click(canvas.getByRole('button', { name: 'Check and save' }))
    await waitFor(() => expect(args.onSaved).toHaveBeenCalledWith('custom-my-agent', 'My agent'))
    await expect(args.onClose).toHaveBeenCalled()
  },
}

export const Checking: Story = {
  parameters: { backend: { 'app.App.CheckAssistant': () => new Promise(() => {}) } },
  play: async ({ canvas, canvasElement }) => {
    await fill(canvas)
    await userEvent.click(canvas.getByRole('button', { name: 'Check only' }))
    await expect(await canvas.findByText('Starting My agent to check it...')).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Check and save' })).toBeDisabled()
    await expectNoA11yViolations(canvasElement)
  },
}

export const NotFound: Story = {
  parameters: { backend: { 'app.App.SaveAssistant': () => ({ saved: false, id: '', check: failed('notfound') }) } },
  play: async ({ canvas, canvasElement, args }) => {
    await fill(canvas)
    await userEvent.click(canvas.getByRole('button', { name: 'Check and save' }))
    await expect(await canvas.findByText(/mead can't find \/Users\/me\/bin\/my-agent/)).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Save anyway' })).toBeVisible()
    await expect(args.onSaved).not.toHaveBeenCalled()
    await expectNoA11yViolations(canvasElement)
  },
}

export const NotExecutable: Story = {
  parameters: { backend: { 'app.App.CheckAssistant': () => failed('notexecutable', 'permission denied') } },
  play: async ({ canvas, canvasElement }) => {
    await fill(canvas)
    await userEvent.click(canvas.getByRole('button', { name: 'Check only' }))
    await expect(await canvas.findByText(/can't be run/)).toBeVisible()
    await expect(canvas.getByText('It said: permission denied')).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

export const NotAnAssistant: Story = {
  parameters: { backend: { 'app.App.CheckAssistant': () => failed('notacp', 'Usage: tool [options]') } },
  play: async ({ canvas, canvasElement }) => {
    await fill(canvas)
    await userEvent.click(canvas.getByRole('button', { name: 'Check only' }))
    await expect(await canvas.findByText(/isn't an assistant that speaks the Agent Client Protocol/)).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

export const TimesOut: Story = {
  parameters: { backend: { 'app.App.CheckAssistant': () => failed('timeout') } },
  play: async ({ canvas, canvasElement }) => {
    await fill(canvas)
    await userEvent.click(canvas.getByRole('button', { name: 'Check only' }))
    await expect(await canvas.findByText(/didn't answer in time/)).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

export const NeedsSignIn: Story = {
  parameters: {
    backend: {
      'app.App.SaveAssistant': () => ({ saved: true, id: 'custom-my-agent', check: { ...ok, reason: 'signin' } }),
    },
  },
  play: async ({ canvas, canvasElement, args }) => {
    await fill(canvas)
    await userEvent.click(canvas.getByRole('button', { name: 'Check and save' }))
    await expect(await canvas.findByText(/you need to sign in first/)).toBeVisible()
    await expect(args.onSaved).toHaveBeenCalled()
    await expect(canvas.getByRole('button', { name: 'Close' })).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

export const KeepsAfterAFailedCheck: Story = {
  parameters: {
    backend: {
      'app.App.SaveAssistant': (...a: unknown[]) =>
        a[1]
          ? { saved: true, id: 'custom-my-agent', check: failed('notfound') }
          : { saved: false, id: '', check: failed('notfound') },
    },
  },
  play: async ({ canvas, args }) => {
    await fill(canvas)
    await userEvent.click(canvas.getByRole('button', { name: 'Check and save' }))
    await userEvent.click(await canvas.findByRole('button', { name: 'Save anyway' }))
    await waitFor(() => expect(args.onSaved).toHaveBeenCalledWith('custom-my-agent', 'My agent'))
  },
}

export const NeedsNameAndProgram: Story = {
  play: async ({ canvas, canvasElement }) => {
    await shown(canvas)
    await userEvent.click(await canvas.findByRole('button', { name: 'Check and save' }))
    await expect(await canvas.findByText('Give it a name and a program.')).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

export const BadEnvironmentLine: Story = {
  play: async ({ canvas }) => {
    await fill(canvas)
    await userEvent.click(await canvas.findByText('Environment variables (optional)'))
    await userEvent.type(canvas.getByLabelText('Environment variables (optional)'), 'good=1{Enter}oops')
    await userEvent.click(canvas.getByRole('button', { name: 'Check and save' }))
    await expect(await canvas.findByText('Line 2 of the environment variables is not NAME=value.')).toBeVisible()
  },
}

export const BackendError: Story = {
  parameters: { backend: { 'app.App.SaveAssistant': fails('the name is too long') } },
  play: async ({ canvas, canvasElement }) => {
    await fill(canvas)
    await userEvent.click(canvas.getByRole('button', { name: 'Check and save' }))
    await expect(await canvas.findByText(/the name is too long/)).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

export const LongText: Story = {
  args: {
    agent: {
      ...mine,
      name: 'An assistant with a very long name that goes on and on and on',
      command:
        '/Users/someone-with-a-long-name/Library/Application Support/Some App/agents/registry/v_1.0.0_abcdef/agent',
    },
  },
  parameters: {
    backend: {
      'app.App.CheckAssistant': () => failed('notacp', 'a very long line of output that keeps going '.repeat(5)),
    },
  },
  play: async ({ canvas, canvasElement }) => {
    await shown(canvas)
    await userEvent.click(await canvas.findByRole('button', { name: 'Check only' }))
    await expect(await canvas.findByTestId('check-result')).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}
