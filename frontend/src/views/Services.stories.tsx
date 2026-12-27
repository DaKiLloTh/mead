import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import Services from './Services'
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
