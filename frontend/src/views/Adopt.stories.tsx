import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import Adopt from './Adopt'

const meta: Meta<typeof Adopt> = {
  title: 'Views/Adopt',
  component: Adopt,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof Adopt>

export const Default: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /scan/i }))
    await expect(await canvas.findByText('VLC')).toBeVisible()
  },
}
