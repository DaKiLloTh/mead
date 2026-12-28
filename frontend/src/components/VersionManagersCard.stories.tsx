import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, waitFor } from 'storybook/test'
import VersionManagersCard from './VersionManagersCard'
import { expectNoA11yViolations } from '../test/axe'
import { fakeManagers } from '../test/armMoveFixtures'

const meta: Meta<typeof VersionManagersCard> = {
  title: 'Components/VersionManagersCard',
  component: VersionManagersCard,
  parameters: { backend: { 'app.App.VersionManagers': () => fakeManagers } },
  decorators: [
    (Story) => (
      <div className="max-w-3xl p-6">
        <Story />
      </div>
    ),
  ],
}
export default meta

type Story = StoryObj<typeof VersionManagersCard>

/** Only managers that are on this Mac; the one that needs a sync is marked. */
export const Managers: Story = {
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole('heading', { name: 'Version managers' })).toBeVisible()
    await expect(canvas.getByRole('heading', { name: 'nodenv (Node)' })).toBeVisible()
    await expect(canvas.getByRole('heading', { name: 'pyenv (Python)' })).toBeVisible()
    await expect(canvas.queryByRole('heading', { name: /rbenv/ })).toBeNull()
    await expect(canvas.getByText('Not synced')).toBeVisible()
    await expect(canvas.getByText('Up to date')).toBeVisible()
    await expect(canvas.getByText('not linked')).toBeVisible()
    await expect(canvas.getByText('Broken links: 1. Syncing removes them.')).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Sync with nodenv' })).toBeEnabled()
    await expectNoA11yViolations(canvasElement)
  },
}

/** Keyboard: focus the button and press Enter; the confirm is auto-accepted in stories. */
export const SyncWithKeyboard: Story = {
  play: async ({ canvas, userEvent }) => {
    const button = await canvas.findByRole('button', { name: 'Sync with nodenv' })
    button.focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(button).toBeEnabled())
  },
}

export const LinksListed: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByText('Links in the versions folder: 2'))
    await expect(canvas.getByText(/20.18.0 -> \/opt\/homebrew\/Cellar\/node@20/)).toBeVisible()
    await expect(canvas.getByText('(broken)')).toBeVisible()
  },
}

/** An old Homebrew without the sync command cannot sync. */
export const NoSyncCommand: Story = {
  parameters: {
    backend: { 'app.App.VersionManagers': () => fakeManagers.map((m) => ({ ...m, available: false })) },
  },
  play: async ({ canvas }) => {
    await expect((await canvas.findAllByText(/has no brew nodenv-sync command/))[0]).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Sync with nodenv' })).toBeDisabled()
  },
}

export const NoVersionsFromHomebrew: Story = {
  parameters: {
    backend: {
      'app.App.VersionManagers': () => [{ ...fakeManagers[0], kegs: [], links: [], broken: 0, needsSync: false }],
    },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Homebrew has no Node versions installed.')).toBeVisible()
  },
}

export const NoManagers: Story = {
  parameters: { backend: { 'app.App.VersionManagers': () => [fakeManagers[2]] } },
  play: async ({ canvasElement }) => {
    await new Promise((r) => setTimeout(r, 200))
    await expect(canvasElement.querySelector('section')).toBeNull()
  },
}
