import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, waitFor } from 'storybook/test'
import Settings from './Settings'

const meta: Meta<typeof Settings> = {
  title: 'Views/Settings',
  component: Settings,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof Settings>

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Settings')).toBeVisible()
  },
}

/** The optional GitHub token sits in Privacy and connections, empty until the user adds one. */
export const GitHubTokenCard: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('heading', { name: 'GitHub access token (optional)' })).toBeVisible()
    await expect(await canvas.findByLabelText('GitHub access token')).toHaveValue('')
  },
}

export const LanguageSelectIsNamed: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('combobox', { name: 'Language' })).toBeVisible()
  },
}

export const AnalyticsOn: Story = {
  play: async ({ canvas }) => {
    const toggle = await canvas.findByLabelText('Send anonymous analytics to Homebrew')
    await waitFor(() => expect(toggle).toBeChecked())
  },
}

export const HomebrewServerWarning: Story = {
  parameters: {
    backend: {
      'app.App.AssistantSetup': () => ({
        path: '/Applications/mead.app/Contents/MacOS/mead',
        command: '/Applications/mead.app/Contents/MacOS/mead --mcp',
        permissions: { enabled: true, tools: { search: true, job_log: false }, shareNotes: true, otherTaps: false },
        readTools: ['search', 'job_log'],
        changeTools: ['install'],
        homebrewServer: ['Claude Desktop', 'Cursor'],
      }),
    },
  },
  play: async ({ canvas }) => {
    // Settings has more than one alert (the mirror warning too), so find this one by its text.
    const alert = (await canvas.findByText(/brew mcp-server/)).closest('[role="alert"]')
    await expect(alert).not.toBeNull()
    await expect(alert).toHaveTextContent('Claude Desktop, Cursor')
    await expect(alert).toHaveTextContent('brew mcp-server')
    const jobLog = await canvas.findByText('Job output (private: off until you turn it on)')
    await expect(jobLog).toBeVisible()
    // Job output is private, so it starts off.
    await expect(jobLog.closest('label')!.querySelector('input')).not.toBeChecked()
  },
}

export const CoolOff: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Wait before suggesting updates')).toBeVisible()
    const select = await canvas.findByRole('combobox', { name: 'Wait' })
    await waitFor(() => expect(select).toBeEnabled())
  },
}

export const DiscoverDownloadsToggle: Story = {
  play: async ({ canvas, userEvent }) => {
    const toggle = await canvas.findByLabelText('Download install statistics for Discover')
    await waitFor(() => expect(toggle).toBeChecked())
    await userEvent.click(toggle)
    await waitFor(() => expect(toggle).not.toBeChecked())
  },
}

export const DiscoverDownloadsOff: Story = {
  parameters: { backend: { 'app.App.DiscoverEnabled': () => false } },
  play: async ({ canvas }) => {
    const toggle = await canvas.findByLabelText('Download install statistics for Discover')
    await expect(toggle).not.toBeChecked()
  },
}

/** Four titled groups, each a region named by its heading. */
export const Groups: Story = {
  play: async ({ canvas }) => {
    for (const name of ['General', 'Homebrew', 'Privacy and connections', 'Your data']) {
      await expect(await canvas.findByRole('region', { name })).toBeVisible()
    }
  },
}
