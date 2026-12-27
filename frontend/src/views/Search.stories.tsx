import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, waitFor } from 'storybook/test'
import Search from './Search'

const meta: Meta<typeof Search> = {
  title: 'Views/Search',
  component: Search,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof Search>

/** Before anything is typed there is a prompt and exactly one decorative bee. */
export const EmptyPrompt: Story = {
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByText('Start typing to search Homebrew.')).toBeVisible()
    await expect(canvasElement.querySelectorAll('svg.bee')).toHaveLength(1)
  },
}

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

export const SortByMostInstalled: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole('textbox'), 'ripgrep')
    await expect(await canvas.findByText('ripgrep-app')).toBeVisible()
    await userEvent.selectOptions(canvas.getByRole('combobox'), 'popularity')
    // The cask has far more installs, so it moves above the formula.
    await waitFor(() => {
      const names = canvas.getAllByText(/^ripgrep(-app)?$/).map((h) => h.textContent)
      expect(names.indexOf('ripgrep-app')).toBeLessThan(names.indexOf('ripgrep'))
    })
  },
}

export const SortByMostInstalledOffline: Story = {
  parameters: {
    backend: {
      'app.App.SearchPopularity': () => {
        throw new Error('offline')
      },
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole('textbox'), 'ripgrep')
    await expect(await canvas.findByText('ripgrep-app')).toBeVisible()
    await userEvent.selectOptions(canvas.getByRole('combobox'), 'popularity')
    await expect(await canvas.findByText(/Couldn't sort by installs/)).toBeVisible()
    await expect(canvas.getByRole('combobox')).toHaveValue('relevance')
  },
}

export const SortRefusedWhenDiscoverIsOff: Story = {
  parameters: {
    backend: {
      'app.App.SearchPopularity': () => {
        throw new Error('discover downloads are turned off in Settings')
      },
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole('textbox'), 'ripgrep')
    await expect(await canvas.findByText('ripgrep-app')).toBeVisible()
    await userEvent.selectOptions(canvas.getByRole('combobox'), 'popularity')
    await expect(await canvas.findByText(/turned off in Settings/)).toBeVisible()
    await expect(canvas.getByRole('combobox')).toHaveValue('relevance')
  },
}
