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

/** A package that lost a library in an upgrade. */
export const BrokenPackages: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('tab', { name: 'Repair' }))
    await userEvent.click(await canvas.findByRole('button', { name: 'Check for broken packages' }))
    await expect(await canvas.findByText('ffmpeg')).toBeVisible()
    await expect(canvas.getByText('/opt/homebrew/opt/x265/lib/libx265.215.dylib')).toBeVisible()
  },
}
