import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import Search from './Search'

const meta: Meta<typeof Search> = {
  title: 'Views/Search',
  component: Search,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof Search>

export const Default: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole('textbox'), 'ripgrep')
    await expect(await canvas.findByText('ripgrep-app')).toBeVisible()
  },
}

export const HiddenByUntrustedTap: Story = {
  parameters: { backend: {} },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole('textbox'), 'vagrant')
    await expect(await canvas.findByText('Trust hashicorp/tap')).toBeVisible()
  },
}

export const NoUntrustedTaps: Story = {
  parameters: { backend: { 'app.App.Taps': () => [] } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole('textbox'), 'wget')
    await expect(await canvas.findByText('wget-app')).toBeVisible()
    await expect(canvas.queryByText(/Trust /)).toBeNull()
  },
}

export const ProvidesCommand: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole('textbox'), 'convert')
    await expect(await canvas.findByText('imagemagick')).toBeVisible()
    await expect(canvas.getByText('Provides the command convert')).toBeVisible()
  },
}
