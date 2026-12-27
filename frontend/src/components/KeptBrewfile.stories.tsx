import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, waitFor } from 'storybook/test'
import KeptBrewfile from './KeptBrewfile'
import { fails } from '../../.storybook/mocks/wailsApi'

const meta: Meta<typeof KeptBrewfile> = {
  title: 'Components/KeptBrewfile',
  component: KeptBrewfile,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof KeptBrewfile>

/** The file differs from the Mac both ways. */
export const Differences: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('/Users/me/.Brewfile')).toBeVisible()
    await expect(await canvas.findByText('visual-studio-code')).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Install these' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Add all' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Check for vulnerabilities' })).toBeVisible()
  },
}

export const InSync: Story = {
  parameters: {
    backend: {
      'app.App.BrewfileDiff': () => ({
        path: '/Users/me/.Brewfile',
        exists: true,
        notInstalled: [],
        notInFile: [],
        inSync: 4,
        other: 0,
      }),
    },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('This Mac matches your Brewfile.')).toBeVisible()
  },
}

/** Nothing is created until a package is added. */
export const NoFileYet: Story = {
  parameters: {
    backend: {
      'app.App.BrewfileInfo': () => ({
        path: '/Users/me/.Brewfile',
        custom: false,
        exists: false,
        vulnsSupported: false,
      }),
      'app.App.BrewfileDiff': () => ({
        path: '/Users/me/.Brewfile',
        exists: false,
        notInstalled: [],
        notInFile: [{ name: 'node', isCask: false, tap: 'homebrew/core' }],
        inSync: 0,
        other: 0,
      }),
    },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/doesn't exist yet/)).toBeVisible()
    await waitFor(() => expect(canvas.queryByRole('button', { name: 'Check for vulnerabilities' })).toBeNull())
  },
}

/** A chosen file shows a way back to the default, and a long path wraps. */
export const ChosenFileWithLongPath: Story = {
  parameters: {
    backend: {
      'app.App.BrewfileInfo': () => ({
        path: '/Users/someone-with-a-long-name/Documents/Projects/dotfiles/machines/work-laptop/homebrew/Brewfile',
        custom: true,
        exists: true,
        vulnsSupported: true,
      }),
    },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('button', { name: 'Use the default' })).toBeVisible()
  },
}

export const CannotRead: Story = {
  parameters: { backend: { 'app.App.BrewfileDiff': fails('permission denied') } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/permission denied/)).toBeVisible()
  },
}
