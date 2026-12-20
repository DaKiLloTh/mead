import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, userEvent, waitFor } from 'storybook/test'
import Updates from './Updates'

const meta: Meta<typeof Updates> = {
  title: 'Views/Updates',
  component: Updates,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof Updates>

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('node')).toBeVisible()
  },
}

export const UpToDate: Story = {
  parameters: { backend: { 'app.App.Outdated': () => [] } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Nothing to update.')).toBeVisible()
  },
}

export const Preview: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByText('Preview'))
    const needed = await canvas.findByText('icu4c@78')
    await waitFor(() => expect(needed).toBeVisible())
    await expect(canvas.getByText('Snoozed, but needed')).toBeVisible()
  },
}
