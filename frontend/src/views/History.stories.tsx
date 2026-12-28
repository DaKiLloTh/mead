import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import History from './History'
import { fails } from '../../.storybook/mocks/wailsApi'

const meta: Meta<typeof History> = {
  title: 'Views/History',
  component: History,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof History>

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('firefox')).toBeVisible()
  },
}

export const LoadError: Story = {
  parameters: { backend: { 'app.App.GetUserData': fails('disk gone') } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/disk gone/)).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Try again' })).toBeVisible()
    await expect(canvas.queryByText('Loading...')).toBeNull()
  },
}

export const Empty: Story = {
  parameters: { backend: { 'app.App.GetUserData': () => ({ history: [] }) } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('No activity yet.')).toBeVisible()
  },
}

/** A change an AI assistant asked for, after the person approved it. */
export const AskedByAnAssistant: Story = {
  parameters: {
    backend: {
      'app.App.GetUserData': () => ({
        history: [
          {
            time: '2026-12-21T10:00:00Z',
            action: 'install',
            name: 'wget',
            isCask: false,
            success: true,
            via: 'Claude',
          },
        ],
      }),
    },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('asked by Claude')).toBeVisible()
  },
}

const upgradeHistory = [
  {
    time: '2026-12-21T10:00:00Z',
    action: 'upgrade',
    name: 'jq',
    isCask: false,
    success: true,
    from: '1.7.1',
    to: '1.8.2',
  },
  { time: '2026-12-21T10:05:00Z', action: 'upgrade', name: 'firefox', isCask: true, success: true },
]

/** A formula upgrade can be reinstalled at its previous version. A cask can't, and the page says so. */
export const InstallPreviousVersion: Story = {
  parameters: {
    backend: {
      'app.App.GetUserData': () => ({ history: upgradeHistory }),
      'app.App.CoreTapped': () => true,
    },
  },
  play: async ({ canvas }) => {
    const undo = await canvas.findByRole('button', { name: /Install previous version \(1\.7\.1\)/ })
    await expect(undo).toBeVisible()
    await expect(canvas.getAllByRole('button', { name: /Install previous version/ })).toHaveLength(1)
    await expect(await canvas.findByText(/can't roll back a cask/)).toBeVisible()
  },
}

/** The button shows where it would go back to, even with a long version. */
export const LongVersionAtNarrowWidth: Story = {
  parameters: {
    viewport: { defaultViewport: 'mobile1' },
    backend: {
      'app.App.GetUserData': () => ({
        history: [{ ...upgradeHistory[0], name: 'a-formula-with-a-very-long-name', from: '2026.12.21.1234567-rc.1_3' }],
      }),
    },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('button', { name: /Install previous version/ })).toBeVisible()
  },
}

/** A job that was still waiting in the queue when mead quit is noted, so nobody wonders whether it ran. */
export const DroppedWhenMeadQuit: Story = {
  parameters: {
    backend: {
      'app.App.GetUserData': () => ({
        history: [
          { time: '2026-12-21T10:00:00Z', action: 'install', name: 'jq', isCask: false, success: true },
          {
            time: '2026-12-21T10:01:00Z',
            action: 'skipped',
            name: 'Install wget',
            isCask: false,
            success: false,
            note: 'quit',
          },
        ],
      }),
    },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Didn't run: mead quit while it was waiting")).toBeVisible()
    await expect(canvas.getByText('Install wget')).toBeVisible()
  },
}
