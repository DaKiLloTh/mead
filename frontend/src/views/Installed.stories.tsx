import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import Installed from './Installed'
import { fails } from '../../.storybook/mocks/wailsApi'

const meta: Meta<typeof Installed> = {
  title: 'Views/Installed',
  component: Installed,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof Installed>

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('git')).toBeVisible()
  },
}

export const Empty: Story = {
  parameters: { backend: { 'app.App.ListInstalled': () => [] } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('No packages match.')).toBeVisible()
  },
}

export const LoadError: Story = {
  parameters: { backend: { 'app.App.ListInstalled': fails('brew list failed') } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/brew list failed/)).toBeVisible()
  },
}
