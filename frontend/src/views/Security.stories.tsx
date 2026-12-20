import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import Security from './Security'

const meta: Meta<typeof Security> = {
  title: 'Views/Security',
  component: Security,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof Security>

export const Default: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /scan/i }))
    await expect(await canvas.findByText('openssl@3')).toBeVisible()
  },
}
