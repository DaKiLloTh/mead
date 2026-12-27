import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, userEvent, within } from 'storybook/test'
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

export const SearchResults: Story = {
  play: async ({ canvas }) => {
    await canvas.findByText('Keynote')
    await userEvent.type(await canvas.findByRole('searchbox'), 'notes{Enter}')
    const results = within(await canvas.findByTestId('appstore-results'))
    // Free, not installed: install button. Already installed: badge instead.
    await expect(await results.findByText('Apple Developer')).toBeVisible()
    await expect(results.getAllByRole('button', { name: 'Install' })).toHaveLength(2)
    await expect(results.getByText('installed')).toBeVisible()
    await expect(results.getByText('£9.99')).toBeVisible()
    // The long name is truncated but keeps its full text in the title.
    await expect(results.getByTitle(/Goodnotes 6: AI Notes/)).toBeVisible()
  },
}

export const SearchNoResults: Story = {
  play: async ({ canvas }) => {
    await userEvent.type(await canvas.findByRole('searchbox'), 'none{Enter}')
    await expect(await canvas.findByText('No apps found.')).toBeVisible()
  },
}

export const SearchFailure: Story = {
  parameters: {
    backend: {
      'app.App.MasSearch': () => {
        throw new Error('Error: network unreachable')
      },
    },
  },
  play: async ({ canvas }) => {
    await userEvent.type(await canvas.findByRole('searchbox'), 'x{Enter}')
    await expect(await canvas.findByRole('alert')).toHaveTextContent('network unreachable')
  },
}

export const RemoveButtonOnInstalledApps: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('button', { name: 'Remove Keynote' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Remove Xcode' })).toBeVisible()
  },
}
