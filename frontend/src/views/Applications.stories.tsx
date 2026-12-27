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

export const NoMatches: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    await canvas.findByText('firefox')
    await userEvent.type(canvas.getByRole('textbox'), 'zzzz-nothing')
    await expect(await canvas.findByText('No applications match.')).toBeVisible()
    await expect(canvasElement.querySelectorAll('svg.bee')).toHaveLength(1)
  },
}

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('firefox')).toBeVisible()
  },
}
