import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, waitFor } from 'storybook/test'
import Settings from './Settings'
import { resetHouseRulesForTests, showHouseRules } from '../context/HouseRulesSignal'
import { resetSettingsForTests, setSettingsTab, showSetting, type SettingsTab } from '../context/SettingsSignal'
import { resetChatForTests } from '../context/AssistantChatSignal'
import { expectNoA11yViolations } from '../test/axe'

const meta: Meta<typeof Settings> = {
  title: 'Views/Settings',
  component: Settings,
  parameters: { backend: {} },
  beforeEach: () => {
    resetSettingsForTests()
    resetHouseRulesForTests()
    resetChatForTests()
  },
}
export default meta

type Story = StoryObj<typeof Settings>

/**
 * In the test run, shows the page light and dark, 900 and 1400 wide, and checks each for accessibility
 * violations and sideways scrolling. The Storybook page itself has no way to switch the browser.
 */
async function everyLook(root: HTMLElement) {
  if (!('__vitest_browser__' in window)) return expectNoA11yViolations(root)
  const { commands, page } = await import('vitest/browser')
  const { emulateColorScheme } = commands as unknown as { emulateColorScheme: (s: string | null) => Promise<void> }
  try {
    for (const scheme of ['light', 'dark']) {
      await emulateColorScheme(scheme)
      for (const width of [900, 1400]) {
        await page.viewport(width, 900)
        await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(document.documentElement.clientWidth)
        await expectNoA11yViolations(root)
      }
    }
  } finally {
    await emulateColorScheme(null)
    await page.viewport(1280, 800)
  }
}

/** The page's own background, which the app's shell paints and a story on its own does not. */
const decorators: Story['decorators'] = [
  (Story) => (
    <div className="bg-base-100 text-base-content min-h-screen">
      <Story />
    </div>
  ),
]

function tabStory(tab: SettingsTab, name: string, headings: string[], backend = {}): Story {
  return {
    parameters: { backend },
    decorators,
    play: async ({ canvas, canvasElement, userEvent }) => {
      await userEvent.click(await canvas.findByRole('tab', { name }))
      await expect(canvas.getByRole('tab', { name })).toHaveAttribute('aria-selected', 'true')
      for (const heading of headings) {
        await expect(await canvas.findByRole('heading', { level: 2, name: heading })).toBeVisible()
      }
      await waitFor(() => expect(canvasElement.querySelector('.loading-spinner:not([hidden])')).toBeNull())
      await everyLook(canvasElement)
    },
  }
}

export const General = tabStory('general', 'General', ['Language', 'Appearance', 'Menu bar'])

export const Updates = tabStory('updates', 'Updates', [
  'Wait before suggesting updates',
  'Tell me about new vulnerabilities',
  'GitHub access token (optional)',
])

export const Privacy = tabStory('privacy', 'Privacy', [
  'Homebrew analytics',
  'Discover',
  'Install preview',
  'AI assistants',
])

export const Meadow = tabStory('meadow', 'Meadow', ['Chat with Meadow', 'House rules'], {
  'app.App.ChatSettings': () => ({ enabled: true, agent: '' }),
})

export const Data = tabStory('data', 'Data', ['Data'])

export const Advanced = tabStory('advanced', 'Advanced', ['Homebrew', 'Casks', 'Mirrors and proxy'])

/** The arrow keys move between the tabs, and Tab goes from the selected tab into what it shows. */
export const Keyboard: Story = {
  play: async ({ canvas, userEvent }) => {
    const general = await canvas.findByRole('tab', { name: 'General' })
    general.focus()
    await userEvent.keyboard('{ArrowRight}')
    await expect(canvas.getByRole('tab', { name: 'Updates' })).toHaveFocus()
    await expect(canvas.getByRole('tab', { name: 'Updates' })).toHaveAttribute('aria-selected', 'true')
    await userEvent.keyboard('{End}')
    await expect(canvas.getByRole('tab', { name: 'Advanced' })).toHaveFocus()
    await userEvent.keyboard('{ArrowRight}')
    await expect(canvas.getByRole('tab', { name: 'General' })).toHaveFocus()
    await userEvent.tab()
    await expect(canvas.getByRole('tabpanel')).toContainElement(document.activeElement as HTMLElement)
  },
}

export const RemembersTheLastTab: Story = {
  beforeEach: () => setSettingsTab('data'),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('tab', { name: 'Data' })).toHaveAttribute('aria-selected', 'true')
  },
}

/** Longer explanations are closed until asked for. */
export const MoreInfo: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('tab', { name: 'Updates' }))
    const more = await canvas.findByRole('button', { name: 'More info: Wait before suggesting updates' })
    const text = canvas.getByText(/Hold each new version back/)
    await expect(text).not.toBeVisible()
    await userEvent.click(more)
    await expect(more).toHaveAttribute('aria-expanded', 'true')
    await expect(text).toBeVisible()
  },
}

export const SearchFindsAcrossTabs: Story = {
  decorators,
  play: async ({ canvas, canvasElement, userEvent }) => {
    const box = await canvas.findByRole('combobox', { name: 'Search settings' })
    await userEvent.type(box, 'proxy')
    await expect(await canvas.findByRole('option', { name: /Mirrors and proxy/ })).toBeVisible()
    await expectNoA11yViolations(canvasElement)
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(canvas.getByRole('tab', { name: 'Advanced' })).toHaveAttribute('aria-selected', 'true'))
    const section = canvasElement.querySelector('[data-guide="settings-mirrors"]')!
    await waitFor(() => expect(section).toContainElement(document.activeElement as HTMLElement))
    await expect(box).toHaveValue('')
  },
}

export const SearchWithNoMatch: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(await canvas.findByRole('combobox', { name: 'Search settings' }), 'zzzz')
    await expect(await canvas.findByText('No settings match.')).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect(canvas.getByRole('combobox', { name: 'Search settings' })).toHaveValue('')
  },
}

/** Meadow's "Edit house rules". */
export const LinkToHouseRules: Story = {
  play: async ({ canvas }) => {
    await canvas.findByRole('tab', { name: 'General' })
    showHouseRules()
    await waitFor(() => expect(canvas.getByLabelText('New rule')).toHaveFocus())
    await expect(canvas.getByRole('tab', { name: 'Meadow' })).toHaveAttribute('aria-selected', 'true')
  },
}

/** The button a rate-limited job or release notes show. */
export const LinkToGitHubToken: Story = {
  play: async ({ canvas }) => {
    await canvas.findByRole('tab', { name: 'General' })
    showSetting('settings-github-token')
    await waitFor(() => expect(canvas.getByRole('tab', { name: 'Updates' })).toHaveAttribute('aria-selected', 'true'))
    await waitFor(() => expect(canvas.getByLabelText('GitHub access token')).toHaveFocus())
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
  beforeEach: () => setSettingsTab('privacy'),
  play: async ({ canvas }) => {
    const alert = (await canvas.findByText(/brew mcp-server/)).closest('[role="alert"]')
    await expect(alert).toBeVisible()
    await expect(alert).toHaveTextContent('Claude Desktop, Cursor')
    const jobLog = await canvas.findByText('Job output (private: off until you turn it on)')
    await expect(jobLog).toBeVisible()
    // Job output is private, so it starts off.
    await expect(jobLog.closest('label')!.querySelector('input')).not.toBeChecked()
  },
}

export const DiscoverDownloadsToggle: Story = {
  beforeEach: () => setSettingsTab('privacy'),
  play: async ({ canvas, userEvent }) => {
    const toggle = await canvas.findByLabelText('Download install statistics for Discover')
    await waitFor(() => expect(toggle).toBeChecked())
    await userEvent.click(toggle)
    await waitFor(() => expect(toggle).not.toBeChecked())
  },
}
