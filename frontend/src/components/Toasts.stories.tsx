import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, waitFor } from 'storybook/test'
import Toasts from './Toasts'
import JobConsole from './JobConsole'
import {
  mockToastsSignal,
  mockJobsSignal,
  mockConsoleOpenSignal,
  type Toast,
  type JobState,
} from '../../.storybook/mocks/JobsContext'

// Toasts reads from useJobs() -- the .storybook/main.ts alias redirects
// that import to .storybook/mocks/JobsContext.tsx, whose `toasts` field is
// a signal (mockToastsSignal) a story can set before rendering. It used to
// be hardcoded to [], so every story here rendered nothing -- Toasts
// returns null whenever the list is empty, same as JobConsole with no jobs.
const meta: Meta<typeof Toasts> = {
  title: 'Components/Toasts',
  component: Toasts,
}
export default meta

type Story = StoryObj<typeof Toasts>

export const Empty: Story = {
  decorators: [
    (Story) => {
      mockToastsSignal.value = []
      return <Story />
    },
  ],
}

export const Success: Story = {
  decorators: [
    (Story) => {
      mockToastsSignal.value = [{ id: '1', type: 'success', message: 'wget installed successfully' }]
      return <Story />
    },
  ],
}

export const Error: Story = {
  decorators: [
    (Story) => {
      mockToastsSignal.value = [{ id: '1', type: 'error', message: 'Failed to uninstall: permission denied' }]
      return <Story />
    },
  ],
}

export const Multiple: Story = {
  decorators: [
    (Story) => {
      const toasts: Toast[] = [
        { id: '1', type: 'success', message: 'wget installed successfully' },
        { id: '2', type: 'info', message: 'Checking for updates…' },
        { id: '3', type: 'error', message: 'Failed to uninstall broken-formula' },
      ]
      mockToastsSignal.value = toasts
      return <Story />
    },
  ],
}

/** Each toast has a dismiss button a keyboard can reach. */
export const DismissWithKeyboard: Story = {
  decorators: [
    (Story) => {
      mockToastsSignal.value = [
        { id: '1', type: 'error', message: 'Failed to uninstall: permission denied' },
        { id: '2', type: 'success', message: 'wget installed successfully' },
      ]
      return <Story />
    },
  ],
  play: async ({ canvas, userEvent }) => {
    const buttons = await canvas.findAllByRole('button', { name: 'Dismiss' })
    await expect(buttons).toHaveLength(2)
    buttons[0].focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(canvas.queryByText('Failed to uninstall: permission denied')).toBeNull())
    await expect(canvas.getByText('wget installed successfully')).toBeInTheDocument()
  },
}

/** Issue #389: toasts sit on the measured top edge of the console, collapsed or open, at any text size. */
function ToastsWithConsole() {
  return (
    <div
      style={{
        height: '100vh',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'flex-end',
      }}
    >
      <JobConsole />
      <Toasts />
    </div>
  )
}

const runningJob: JobState = {
  id: 'install-wget',
  title: 'Install wget',
  status: 'running',
  startedAt: 0,
  quiet: false,
  interactive: false,
  lines: [{ stream: 'stdout', text: '==> Downloading wget' }],
}

export const AboveConsole: Story = {
  render: () => <ToastsWithConsole />,
  decorators: [
    (Story) => {
      mockJobsSignal.value = [runningJob]
      mockConsoleOpenSignal.value = false
      mockToastsSignal.value = [{ id: '1', type: 'success', message: 'wget installed successfully' }]
      return <Story />
    },
  ],
  play: async ({ canvasElement }) => {
    const toast = () => canvasElement.querySelector('.toast') as HTMLElement
    const consoleEl = () => canvasElement.querySelector('.border-t') as HTMLElement
    const clear = () => toast().getBoundingClientRect().bottom <= consoleEl().getBoundingClientRect().top + 1
    await waitFor(() => expect(clear()).toBe(true))
    mockConsoleOpenSignal.value = true
    await waitFor(() => expect(consoleEl().getBoundingClientRect().height).toBeGreaterThan(200))
    await waitFor(() => expect(clear()).toBe(true))
    canvasElement.ownerDocument.documentElement.style.fontSize = '24px'
    await waitFor(() => expect(clear()).toBe(true))
    canvasElement.ownerDocument.documentElement.style.fontSize = ''
  },
}
