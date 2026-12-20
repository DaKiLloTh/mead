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

export const Repair: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('tab', { name: 'Repair' }))
    await expect(await canvas.findByRole('button', { name: 'Repair taps' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Reset' })).toBeVisible()
    await expect(await canvas.findByRole('option', { name: 'hashicorp/tap' })).toBeInTheDocument()
  },
}
