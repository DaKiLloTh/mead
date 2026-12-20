import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import Dashboard from './Dashboard'

const meta: Meta<typeof Dashboard> = {
  title: 'Views/Dashboard',
  component: Dashboard,
  parameters: { backend: {} },
  args: { onNavigate: () => {}, onNavigateInstalled: () => {} },
}
export default meta

type Story = StoryObj<typeof Dashboard>

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Dashboard')).toBeVisible()
  },
}
