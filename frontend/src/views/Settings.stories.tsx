import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, waitFor } from 'storybook/test'
import Settings from './Settings'

const meta: Meta<typeof Settings> = {
  title: 'Views/Settings',
  component: Settings,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof Settings>

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Settings')).toBeVisible()
  },
}

export const AnalyticsOn: Story = {
  play: async ({ canvas }) => {
    const toggle = await canvas.findByLabelText('Send anonymous analytics to Homebrew')
    await waitFor(() => expect(toggle).toBeChecked())
  },
}
