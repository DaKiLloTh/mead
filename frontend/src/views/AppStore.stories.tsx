import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import AppStore from './AppStore'

const meta: Meta<typeof AppStore> = {
  title: 'Views/AppStore',
  component: AppStore,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof AppStore>

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Keynote')).toBeVisible()
  },
}

export const MasNotInstalled: Story = {
  parameters: { backend: { 'app.App.MasAvailable': () => false } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('button', { name: 'brew install mas' })).toBeVisible()
  },
}
