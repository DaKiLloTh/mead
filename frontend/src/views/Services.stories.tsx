import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, waitFor } from 'storybook/test'
import Services from './Services'
import { expectTablesReadable } from '../test/tableWidth'
import { fails } from '../../.storybook/mocks/wailsApi'

const meta: Meta<typeof Services> = {
  title: 'Views/Services',
  component: Services,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof Services>

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('redis')).toBeVisible()
    // Only the running service can be stopped.
    await expect(canvas.getAllByTitle('Stop')).toHaveLength(1)
    await expect(canvas.getAllByTitle('Start')).toHaveLength(2)
  },
}

export const LoadError: Story = {
  parameters: { backend: { 'app.App.Services': fails('brew services failed') } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/brew services failed/)).toBeVisible()
    await expect(canvas.getByText("Couldn't load services")).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Try again' })).toBeVisible()
    await expect(canvas.queryByRole('table')).toBeNull()
  },
}

export const Empty: Story = {
  parameters: { backend: { 'app.App.Services': () => [] } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('No services installed yet.')).toBeVisible()
  },
}

// Narrow container: the name column keeps its room, User and PID drop out.
export const NarrowXL: Story = {
  decorators: [
    (Story) => (
      <div style={{ width: 560, fontSize: '125%' }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('redis')).toBeVisible()
    await expect(canvas.getByText('User')).not.toBeVisible()
    await expect(canvas.getByText('Name')).toBeVisible()
  },
}

export const FailedService: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByText('Exit code 1'))
    await expect(await canvas.findByText(/already exists/)).toBeVisible()
    await expect(canvas.getByText('Run until I stop it')).toBeVisible()
  },
}

export const NoLog: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByText('nginx'))
    await expect(await canvas.findByText("This service doesn't keep a log.")).toBeVisible()
  },
}

export const ForceStop: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByText('redis'))
    await expect(await canvas.findByText('/opt/homebrew/opt/redis/sh.brew.redis.plist')).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Force stop' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Reveal in Finder' })).toBeVisible()
  },
}

export const NoForceStopWhenStopped: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByText('nginx'))
    await canvas.findByText("This service doesn't keep a log.")
    await expect(canvas.queryByRole('button', { name: 'Force stop' })).toBeNull()
  },
}

const redisEnv = (text: string) => () => ({ path: '~/.homebrew/services/redis.env', text, exists: text !== '' })

export const EditEnvironment: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByText('redis'))
    await userEvent.click(await canvas.findByRole('button', { name: 'Environment' }))
    const box = await canvas.findByRole('textbox', { name: 'Environment' })
    // It's disabled until the file has loaded.
    await waitFor(() => expect(box).toBeEnabled())
    await expect(canvas.getByRole('button', { name: 'Save' })).toBeDisabled()
    // Focus it directly rather than tabbing to it.
    box.focus()
    await userEvent.keyboard('PORT=6380')
    await expect(box).toHaveValue('PORT=6380')
    const save = canvas.getByRole('button', { name: 'Save' })
    // The button turns on after the text change re-renders, so wait for it.
    await waitFor(() => expect(save).toBeEnabled())
    await userEvent.click(save)
    await expect(await canvas.findByText(/Saved\./)).toBeVisible()
  },
}

export const ExistingEnvironment: Story = {
  parameters: { backend: { 'app.App.ServiceEnv': redisEnv('# cache size\nMAXMEMORY=256mb\nTZ=Europe/London\n') } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByText('redis'))
    await userEvent.click(await canvas.findByRole('button', { name: 'Environment' }))
    const box = await canvas.findByRole('textbox', { name: 'Environment' })
    // The text arrives once the file has loaded.
    await waitFor(() => expect(box).toHaveValue('# cache size\nMAXMEMORY=256mb\nTZ=Europe/London\n'))
    await expect(canvas.getByText(/redis\.env/)).toBeVisible()
  },
}

/** The error from a bad line is shown and what was typed stays. */
export const EnvironmentRefused: Story = {
  parameters: { backend: { 'app.App.SetServiceEnv': fails('line 1: "oops" needs a KEY=value') } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByText('redis'))
    await userEvent.click(await canvas.findByRole('button', { name: 'Environment' }))
    const box = await canvas.findByRole('textbox', { name: 'Environment' })
    // It's disabled until the file has loaded.
    await waitFor(() => expect(box).toBeEnabled())
    box.focus()
    await userEvent.keyboard('oops')
    const save = canvas.getByRole('button', { name: 'Save' })
    // The button turns on after the text change re-renders, so wait for it.
    await waitFor(() => expect(save).toBeEnabled())
    await userEvent.click(save)
    await expect(await canvas.findByText(/needs a KEY=value/)).toBeVisible()
    await expect(box).toHaveValue('oops')
  },
}

/** A long value wraps in the box instead of widening the page. */
export const LongEnvironmentValue: Story = {
  parameters: { backend: { 'app.App.ServiceEnv': redisEnv(`JAVA_OPTS=${'-Dsome.long.option=value '.repeat(20)}\n`) } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByText('redis'))
    await userEvent.click(await canvas.findByRole('button', { name: 'Environment' }))
    const box = await canvas.findByRole('textbox', { name: 'Environment' })
    // It's disabled until the file has loaded.
    await waitFor(() => expect(box).toBeEnabled())
    await expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth + 1)
  },
}

export const EnvironmentOfRootService: Story = {
  parameters: {
    backend: {
      'app.App.Services': () => [
        { name: 'redis', status: 'started', user: 'root', running: true, pid: 4242, registered: true },
      ],
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByText('redis'))
    await userEvent.click(await canvas.findByRole('button', { name: 'Environment' }))
    await expect(await canvas.findByText(/runs as root|run as root/)).toBeVisible()
    await expect(canvas.queryByRole('textbox', { name: 'Environment' })).toBeNull()
  },
}

// The width the Meadow panel leaves at a 440px container: columns give way, names wrap.
export const PanelOpen: Story = {
  decorators: [
    (Story) => (
      <div style={{ width: 440 }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas, canvasElement }) => {
    await canvas.findByText('redis')
    await expectTablesReadable(canvasElement)
  },
}
