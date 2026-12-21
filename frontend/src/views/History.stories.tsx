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

/** A change an AI assistant asked for, after the person approved it. */
export const AskedByAnAssistant: Story = {
  parameters: {
    backend: {
      'app.App.GetUserData': () => ({
        history: [
          {
            time: '2026-12-21T10:00:00Z',
            action: 'install',
            name: 'wget',
            isCask: false,
            success: true,
            via: 'Claude',
          },
        ],
      }),
    },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('asked by Claude')).toBeVisible()
  },
}
