import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import Updates from './Updates'

const meta: Meta<typeof Updates> = {
  title: 'Views/Updates',
  component: Updates,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof Updates>

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('node')).toBeVisible()
  },
}

export const UpToDate: Story = {
  parameters: { backend: { 'app.App.Outdated': () => [] } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Nothing to update.')).toBeVisible()
  },
}
