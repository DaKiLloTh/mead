import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import Applications from './Applications'

const meta: Meta<typeof Applications> = {
  title: 'Views/Applications',
  component: Applications,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof Applications>

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('firefox')).toBeVisible()
  },
}
