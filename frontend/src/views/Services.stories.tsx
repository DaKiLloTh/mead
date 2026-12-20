import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import Services from './Services'
import { fails } from '../../.storybook/mocks/wailsApi'

const meta: Meta<typeof Services> = {
  title: 'Views/Services',
  component: Services,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof Services>

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('redis')).toBeVisible()
    // Only the running service can be stopped.
    await expect(canvas.getAllByTitle('Stop')).toHaveLength(1)
    await expect(canvas.getAllByTitle('Start')).toHaveLength(2)
  },
}

export const LoadError: Story = {
  parameters: { backend: { 'app.App.Services': fails('brew services failed') } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/brew services failed/)).toBeVisible()
  },
}
