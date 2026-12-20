import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import History from './History'

const meta: Meta<typeof History> = {
  title: 'Views/History',
  component: History,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof History>

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('firefox')).toBeVisible()
  },
}

export const Empty: Story = {
  parameters: { backend: { 'app.App.GetUserData': () => ({ history: [] }) } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('No activity yet.')).toBeVisible()
  },
}
