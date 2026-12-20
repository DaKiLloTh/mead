import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import Collections from './Collections'

const meta: Meta<typeof Collections> = {
  title: 'Views/Collections',
  component: Collections,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof Collections>

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Browsers')).toBeVisible()
  },
}
