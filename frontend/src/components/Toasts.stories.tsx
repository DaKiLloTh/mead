import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, waitFor } from 'storybook/test'
import { expectNoA11yViolations } from '../test/axe'
import { chatEnabledSignal, panelOpenSignal } from '../context/AssistantChatSignal'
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

export const WithFlags: Story = {
  decorators: [
    (Story) => {
      mockToastsSignal.value = [
        { id: '1', type: 'success', message: 'Installed ripgrep-all (--build-from-source, --HEAD)' },
      ]
      return <Story />
    },
  ],
  play: async ({ canvas }) => {
    // The flags are set in the mono font, so "--" is never drawn as a single short dash.
    const flag = await canvas.findByText('--build-from-source')
    await expect(flag.tagName).toBe('CODE')
    await expect(getComputedStyle(flag).fontFamily).toMatch(/mono/i)
    await expect(canvas.getByRole('region', { name: 'Notifications' })).toBeInTheDocument()
    await expectNoA11yViolations(canvas.getByRole('region', { name: 'Notifications' }))
  },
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

export const MultipleChecked: Story = {
  ...Multiple,
  play: async ({ canvas, canvasElement }) => {
    await expect(canvas.getAllByRole('status')).toHaveLength(2)
    await expect(canvas.getAllByRole('alert')).toHaveLength(1)
    await expect(canvas.getByRole('region', { name: 'Notifications' })).toBeInTheDocument()
    // Newest on top.
    const texts = [...canvasElement.querySelectorAll('.alert')].map((el) => el.textContent)
    await expect(texts[0]).toContain('broken-formula')
    await expectNoA11yViolations(canvasElement)
  },
}

/** More than three: the newest three show, with a count for the rest. */
export const TooMany: Story = {
  decorators: [
    (Story) => {
      mockToastsSignal.value = ['one', 'two', 'three', 'four', 'five'].map((m, i) => ({
        id: String(i),
        type: i === 0 ? 'error' : 'info',
        message: `Message ${m}`,
      }))
      return <Story />
    },
  ],
  play: async ({ canvas, canvasElement }) => {
    await expect(canvasElement.querySelectorAll('.alert')).toHaveLength(3)
    await expect(canvas.getByText('Message five')).toBeInTheDocument()
    await expect(canvas.queryByText('Message one')).toBeNull()
    await expect(canvas.getByText('+2 more')).toBeInTheDocument()
    await expectNoA11yViolations(canvasElement)
    // Dismissing one lets the next waiting toast in.
    canvas.getAllByRole('button', { name: 'Dismiss' })[0].click()
    await waitFor(() => expect(canvas.getByText('Message two')).toBeInTheDocument())
    await expect(canvas.getByText('+1 more')).toBeInTheDocument()
  },
}

/** Issue #441: with the Meadow panel open the stack sits to its left and never covers it. */
export const BesideMeadowPanel: Story = {
  render: () => (
    <div style={{ height: '100vh', position: 'relative' }}>
      <div
        id="assistant-panel"
        className="bg-base-200 border-l border-base-300"
        style={{ position: 'absolute', top: 0, bottom: 0, right: 0, width: '24rem' }}
      >
        Meadow
      </div>
      <Toasts />
    </div>
  ),
  decorators: [
    (Story) => {
      chatEnabledSignal.value = true
      panelOpenSignal.value = true
      mockToastsSignal.value = [
        { id: '1', type: 'success', message: 'wget installed successfully' },
        { id: '2', type: 'error', message: 'Failed to uninstall broken-formula' },
        { id: '3', type: 'info', message: 'Checking for updates…' },
        { id: '4', type: 'info', message: 'Updated the Meadow panel' },
      ]
      return <Story />
    },
  ],
  play: async ({ canvasElement }) => {
    const rect = (sel: string) => (canvasElement.querySelector(sel) as HTMLElement).getBoundingClientRect()
    await waitFor(() => expect(rect('.toast').right).toBeLessThanOrEqual(rect('#assistant-panel').left + 1))
    // Cleanup so other stories start with the panel closed.
    panelOpenSignal.value = false
    chatEnabledSignal.value = false
  },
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
    // Newest first, so the error is the second one.
    const errorToast = canvas.getByText('Failed to uninstall: permission denied').closest('.alert') as HTMLElement
    const button = errorToast.querySelector('button') as HTMLButtonElement
    await expect(buttons[1]).toBe(button)
    button.focus()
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

/** A failed job's toast says what went wrong in a plain sentence under the usual message. */
export const FailedJobExplained: Story = {
  decorators: [
    (Story) => {
      mockToastsSignal.value = [
        {
          id: '1',
          type: 'error',
          message: 'Upgrade netbird-ui failed: exit status 1',
          jobId: 'j1',
          explanation: { kind: 'appManagement', summary: '', cause: '', nextStep: '' },
        },
      ]
      return <Story />
    },
  ],
  play: async ({ canvas }) => {
    const alert = await canvas.findByRole('alert')
    await expect(alert).toHaveTextContent('Upgrade netbird-ui failed')
    await expect(alert).toHaveTextContent('macOS stopped Homebrew from changing an app in /Applications.')
    await expectNoA11yViolations(alert)
  },
}
