import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import Maintenance from './Maintenance'

const meta: Meta<typeof Maintenance> = {
  title: 'Views/Maintenance',
  component: Maintenance,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof Maintenance>

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Maintenance')).toBeVisible()
  },
}
