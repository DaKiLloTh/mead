import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, waitFor } from 'storybook/test'
import { outdatedSignal } from '../context/OutdatedSignal'
import { userDataSignal } from '../context/UserDataContext'
import Dashboard from './Dashboard'

const meta: Meta<typeof Dashboard> = {
  title: 'Views/Dashboard',
  component: Dashboard,
  parameters: { backend: {} },
  args: { onNavigate: () => {}, onNavigateInstalled: () => {} },
}
export default meta

type Story = StoryObj<typeof Dashboard>

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Dashboard')).toBeVisible()
  },
}

const snoozed = (keys: string[]) => () => {
  const before = userDataSignal.value
  userDataSignal.value = {
    ...before,
    snoozed: Object.fromEntries(keys.map((k) => [k, '2999-01-01T00:00:00Z'])),
  } as typeof before
  return () => void (userDataSignal.value = before)
}

/** One of the two updates is snoozed, so there's still something to upgrade. */
export const OneSnoozed: Story = {
  beforeEach: snoozed(['formula:node']),
  play: async ({ canvas }) => {
    const button = await canvas.findByRole('button', { name: /Upgrade all/ })
    await waitFor(() => expect(outdatedSignal.value.items).toHaveLength(2))
    await expect(button).toBeEnabled()
  },
}

export const EverythingSnoozed: Story = {
  beforeEach: snoozed(['formula:node', 'cask:firefox']),
  play: async ({ canvas }) => {
    const button = await canvas.findByRole('button', { name: /Upgrade all/ })
    await waitFor(() => expect(button).toBeDisabled())
  },
}
