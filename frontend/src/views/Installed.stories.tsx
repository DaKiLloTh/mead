import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, waitFor } from 'storybook/test'
import Installed from './Installed'
import { fails, fakePackage } from '../../.storybook/mocks/wailsApi'

const meta: Meta<typeof Installed> = {
  title: 'Views/Installed',
  component: Installed,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof Installed>

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('git')).toBeVisible()
  },
}

export const Empty: Story = {
  parameters: { backend: { 'app.App.ListInstalled': () => [] } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('No packages match.')).toBeVisible()
  },
}

// Casks can be pinned too. One that updates itself says it may still update.
export const PinnedCask: Story = {
  parameters: {
    backend: {
      'app.App.ListInstalled': () => [
        fakePackage('slack', true, { autoUpdates: true, pinned: true }),
        fakePackage('iterm2', true),
      ],
    },
  },
  play: async ({ canvas }) => {
    const row = (await canvas.findByText('slack')).closest('tr')!
    await expect(row.querySelector('button[title="Unpin"]')).toBeTruthy()
    const other = (await canvas.findByText('iterm2')).closest('tr')!
    await expect(other.querySelector('button[title="Pin"]')).toBeTruthy()
  },
}

export const LoadError: Story = {
  parameters: { backend: { 'app.App.ListInstalled': fails('brew list failed') } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/brew list failed/)).toBeVisible()
  },
}

// The smallest window mead allows, less the sidebar. Names have to stay readable.
export const NarrowWindow: Story = {
  parameters: {
    viewport: { options: { smallest: { name: 'Smallest window', styles: { width: '820px', height: '560px' } } } },
  },
  globals: { viewport: { value: 'smallest' } },
  decorators: [
    (Story) => (
      <div style={{ width: 597 }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas }) => {
    const cell = (await canvas.findByText('git')).closest('td')!
    await expect(window.innerWidth).toBe(820)
    await expect(cell.getBoundingClientRect().width).toBeGreaterThan(150)
    await expect(canvas.getByText('Type')).not.toBeVisible()
  },
}

/** Each row can add its package to the Brewfile mead keeps, or take it out. */
export const BrewfileButtons: Story = {
  parameters: {
    backend: {
      'app.App.ListInstalled': () => [fakePackage('node', false), fakePackage('wget', false)],
      'app.App.BrewfileEntries': () => [{ kind: 'brew', name: 'node' }],
    },
  },
  play: async ({ canvas }) => {
    const listed = (await canvas.findByText('node')).closest('tr')!
    await waitFor(() => expect(listed.querySelector('button[title="Remove from Brewfile"]')).toBeTruthy())
    const other = (await canvas.findByText('wget')).closest('tr')!
    await expect(other.querySelector('button[title="Add to Brewfile"]')).toBeTruthy()
  },
}
