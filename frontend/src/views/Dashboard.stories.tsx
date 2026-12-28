import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, waitFor } from 'storybook/test'
import { outdatedSignal } from '../context/OutdatedSignal'
import { systemInfoSignal } from '../context/SystemInfoSignal'
import { setupChecklistOpenSignal } from '../context/SetupSignal'
import { userDataSignal } from '../context/UserDataContext'
import Dashboard from './Dashboard'
import { fails, fakePackage } from '../../.storybook/mocks/wailsApi'

const meta: Meta<typeof Dashboard> = {
  title: 'Views/Dashboard',
  component: Dashboard,
  parameters: { backend: {} },
  args: { onNavigate: () => {}, onNavigateInstalled: () => {}, onSearch: () => {} },
}
export default meta

type Story = StoryObj<typeof Dashboard>

export const Default: Story = {
  play: async ({ canvas, canvasElement }) => {
    // The page name is the h1; the status line below it is announced.
    await expect(await canvas.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument()
    const status = await canvas.findByText('2 packages can be upgraded')
    await expect(status).toBeVisible()
    await expect(status).toHaveAttribute('role', 'status')
    await expect(await canvas.findByText('1.2 GB')).toBeVisible()
    await expect(await canvas.findByRole('button', { name: 'Upgrade node' })).toBeEnabled()
    // Updates are waiting: the banner offers a review, and the smug bee stays away.
    await expect(await canvas.findByRole('button', { name: 'Review' })).toBeEnabled()
    await expect(canvasElement.querySelectorAll('svg.bee')).toHaveLength(0)
  },
}

/** A cask whose app is gone counts in the health panel, and a different version does not. Opens Repair. */
export const BrokenCasksInHealth: Story = {
  play: async ({ canvas }) => {
    const row = await canvas.findByRole('button', { name: /Broken casks/ })
    await waitFor(() => expect(row).toHaveTextContent('Broken casks1'))
    await expect(row).toHaveAttribute('title', 'Casks whose app is missing or that an update left half done')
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
export const NoActivity: Story = {
  parameters: { backend: { 'app.App.GetUserData': () => ({ history: [] }) } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('No activity yet.')).toBeVisible()
    await expect(canvas.getByText(/Installs, upgrades and removals/)).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Find a package to install' })).toBeVisible()
  },
}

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
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByText('Everything is up to date.')).toBeVisible()
    await expect(canvas.queryByRole('button', { name: /Upgrade all/ })).toBeNull()
    await expect(canvas.queryByRole('button', { name: 'Review' })).toBeNull()
    // The smug bee is the one bee on the page, and it is decorative.
    await waitFor(() => expect(canvasElement.querySelectorAll('svg.bee')).toHaveLength(1))
    await expect(canvasElement.querySelector('svg.bee')).toHaveAttribute('aria-hidden', 'true')
  },
}

/** The smallest window, where the panels stack. */
export const Narrow: Story = {
  decorators: [(Story) => <div style={{ width: 560 }}>{Story()}</div>],
  play: async ({ canvas, canvasElement }) => {
    await canvas.findByText('1.2 GB')
    const page = canvasElement.querySelector('[class*="@container"]')!
    await expect(page.scrollWidth).toBeLessThanOrEqual(page.clientWidth)
  },
}

/** A package Homebrew renamed, still installed under the old name. */
export const RenamedPackage: Story = {
  parameters: {
    backend: { 'app.App.ListInstalled': () => [fakePackage('certifi', false, { renamedFrom: 'python-certifi' })] },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('heading', { name: 'Renamed packages' })).toBeVisible()
    await expect(await canvas.findByRole('button', { name: 'Move python-certifi to certifi' })).toBeEnabled()
  },
}

/** Homebrew isn't installed: the install command, and a way into the setup checks. */
export const HomebrewMissing: Story = {
  parameters: {
    backend: {
      'app.App.GetSystemInfo': fails('could not find the `brew` executable on this system; is Homebrew installed'),
    },
  },
  beforeEach: () => {
    systemInfoSignal.value = {
      info: null,
      loading: false,
      error: 'could not find the `brew` executable on this system; is Homebrew installed',
    } as never
    setupChecklistOpenSignal.value = false
    return () => {
      systemInfoSignal.value = { info: null, loading: true, error: null } as never
    }
  },
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByText(/mead needs Homebrew installed/)).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Check my setup' }))
    await waitFor(() => expect(setupChecklistOpenSignal.value).toBe(true))
  },
}
