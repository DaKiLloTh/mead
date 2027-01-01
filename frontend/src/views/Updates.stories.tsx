import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, userEvent, waitFor } from 'storybook/test'
import Updates from './Updates'
import { refreshInstalledPackages } from '../context/InstalledPackagesSignal'
import { expectTablesReadable } from '../test/tableWidth'

const meta: Meta<typeof Updates> = {
  title: 'Views/Updates',
  component: Updates,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof Updates>

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('node')).toBeVisible()
  },
}

/** An update for a deprecated package says why it's deprecated and what replaces it. */
export const DeprecatedUpdate: Story = {
  parameters: {
    backend: {
      'app.App.Outdated': () => [
        { name: 'old-tool', isCask: false, installedVersions: ['1.2.3'], currentVersion: '1.2.4', pinned: false },
        { name: 'node', isCask: false, installedVersions: ['24.1.0'], currentVersion: '24.2.0', pinned: false },
      ],
    },
  },
  play: async ({ canvas }) => {
    refreshInstalledPackages()
    const notice = await canvas.findByTestId('deprecation-notice')
    await expect(notice).toHaveTextContent('Deprecated: nobody maintains it any more. Use new-tool.')
    await expect(canvas.getAllByTestId('deprecation-notice')).toHaveLength(1)
  },
}

export const UpToDate: Story = {
  parameters: { backend: { 'app.App.Outdated': () => [] } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Nothing to update.')).toBeVisible()
  },
}

// Each kind of cask has its own switch, and both are saved.
export const IncludeCasksSwitches: Story = {
  play: async ({ canvas }) => {
    const auto = await canvas.findByLabelText('Include apps that update themselves')
    const latest = canvas.getByLabelText('Include apps marked latest')
    await expect(auto).not.toBeChecked()
    await expect(latest).not.toBeChecked()
    await userEvent.click(latest)
    await expect(latest).toBeChecked()
    await expect(auto).not.toBeChecked()
    // Both are reachable from the keyboard.
    auto.focus()
    await userEvent.keyboard(' ')
    await expect(auto).toBeChecked()
  },
}

const held = (name: string, heldDays: number, over = {}) => ({
  name,
  isCask: false,
  installedVersions: ['1.0.0'],
  currentVersion: '1.1.0',
  pinned: false,
  heldDays,
  securityFix: false,
  ...over,
})

/** Held updates are listed after the ready ones, and can still be upgraded by hand. */
export const HeldBack: Story = {
  parameters: {
    backend: {
      'app.App.Outdated': () => [
        held('ready-one', 0),
        held('wait-a-bit', 2),
        held('a-package-with-a-very-long-name-that-keeps-going-and-going', 7),
      ],
    },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('wait-a-bit')).toBeVisible()
    await expect(await canvas.findByText('Held: 2 days left')).toBeVisible()
    await expect(canvas.getByText('Held: 7 days left')).toBeVisible()
    await expect(canvas.getByText(/1 package can be upgraded/)).toBeVisible()
    await expect(canvas.getByText(/2 on hold/)).toBeVisible()
    await expect(canvas.getAllByRole('button', { name: 'Upgrade' })).toHaveLength(3)
  },
}

export const EverythingHeld: Story = {
  parameters: { backend: { 'app.App.Outdated': () => [held('wait-a-bit', 1)] } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Held: 1 day left')).toBeVisible()
    await expect(canvas.getByText(/Everything is up to date/)).toBeVisible()
    await expect(canvas.queryByRole('button', { name: 'Upgrade all' })).toBeNull()
  },
}

/** A fix for a known vulnerability doesn't wait. */
export const SecurityFix: Story = {
  parameters: {
    backend: { 'app.App.Outdated': () => [held('curl', 0, { securityFix: true }), held('wait-a-bit', 3)] },
  },
  play: async ({ canvas }) => {
    const security = await canvas.findByText('Security fix')
    await expect(security).toBeVisible()
    await expect(security.closest('.badge')).toHaveClass('badge-error')
    const heldBadge = canvas.getByText('Held: 3 days left')
    await expect(heldBadge).toBeVisible()
    await expect(heldBadge.closest('.badge')).toHaveClass('badge-outline', 'badge-warning')
    await expect(canvas.getByTestId('updates-summary')).toHaveTextContent(/1/)
  },
}

/** The arrow beside a package opens what's new in its update, and closes it again. */
export const ReleaseNotes: Story = {
  play: async ({ canvas }) => {
    const toggle = await canvas.findByRole('button', { name: "What's new in node" })
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    toggle.focus()
    await userEvent.keyboard('{Enter}')
    const heading = await canvas.findByText('Node 24.2.0')
    await expect(heading).toBeVisible()
    await expect(heading.closest('td')).toHaveClass('bg-surface-hi')
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(canvas.queryByText('Node 24.2.0')).toBeNull())
  },
}

export const Preview: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByText('Preview'))
    const needed = await canvas.findByText('icu4c@78')
    await waitFor(() => expect(needed).toBeVisible())
    await expect(canvas.getByText('Snoozed, but needed')).toBeVisible()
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
    const cell = (await canvas.findByText('node')).closest('td')!
    await expect(window.innerWidth).toBe(820)
    await expect(cell.getBoundingClientRect().width).toBeGreaterThan(150)
    await expect(canvas.getByText('Type')).not.toBeVisible()
  },
}

// At the smallest window the header controls wrap onto another line and the
// primary action stays inside the page.
export const NarrowHeader: Story = {
  globals: { viewport: { value: 'smallest' } },
  parameters: {
    viewport: { options: { smallest: { name: 'Smallest window', styles: { width: '820px', height: '560px' } } } },
  },
  decorators: [
    (Story) => (
      <div style={{ width: 597 }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas }) => {
    const upgradeAll = await canvas.findByRole('button', { name: 'Upgrade all' })
    await waitFor(() => {
      const r = upgradeAll.getBoundingClientRect()
      expect(r.right).toBeLessThanOrEqual(597)
      expect(r.left).toBeGreaterThanOrEqual(0)
    })
    await expect(canvas.getByRole('button', { name: 'Preview' })).toBeVisible()
  },
}

// The badges wrap under a long name instead of being clipped away, and the name wraps too.
export const NarrowBadges: Story = {
  globals: { viewport: { value: 'smallest' } },
  parameters: {
    viewport: { options: { smallest: { name: 'Smallest window', styles: { width: '820px', height: '560px' } } } },
    backend: {
      'app.App.Outdated': () => [
        held('a-package-with-a-very-long-name-that-keeps-going-and-going', 7, { securityFix: true }),
      ],
    },
  },
  decorators: [
    (Story) => (
      <div style={{ width: 597 }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas }) => {
    const fix = await canvas.findByText('Security fix')
    const hold = canvas.getByText('Held: 7 days left')
    await expect(fix).toBeVisible()
    await expect(hold).toBeVisible()
    const cell = fix.closest('td')!.getBoundingClientRect()
    await expect(hold.getBoundingClientRect().right).toBeLessThanOrEqual(cell.right)
    await expect(fix.closest('.badge')!.getBoundingClientRect().right).toBeLessThanOrEqual(cell.right)
    await expect(hold.closest('.badge')!.getBoundingClientRect().right).toBeLessThanOrEqual(cell.right)
    const name = canvas.getByTitle('a-package-with-a-very-long-name-that-keeps-going-and-going')
    // The long name wraps onto more lines rather than being cut off.
    await expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth + 1)
    await expect(name.clientWidth).toBeGreaterThan(100)
  },
}

// The width the Meadow panel leaves at a 440px container: columns give way, names wrap.
export const PanelOpen: Story = {
  parameters: {
    backend: {
      'app.App.Outdated': () => [
        held('curl', 0, { securityFix: true }),
        held('a-rather-long-package-name-with-many-parts@3.14', 3, { securityFix: true }),
      ],
    },
  },
  decorators: [
    (Story) => (
      <div style={{ width: 440 }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas, canvasElement }) => {
    await canvas.findByText('curl')
    await expectTablesReadable(canvasElement)
  },
}

const slack = { cask: 'slack', name: 'Slack', path: '/Applications/Slack.app', bundleId: 'com.tinyspeck.slackmacgap' }

/** A cask whose app is open gets an "Open" marker, and the others do not. */
export const OpenAppMarked: Story = {
  parameters: {
    backend: {
      'app.App.Outdated': () => [
        { name: 'slack', isCask: true, installedVersions: ['4.44.0'], currentVersion: '4.45.0', pinned: false },
        { name: 'rectangle', isCask: true, installedVersions: ['0.87'], currentVersion: '0.88', pinned: false },
        { name: 'node', isCask: false, installedVersions: ['24.1.0'], currentVersion: '24.2.0', pinned: false },
      ],
      'app.App.RunningApps': () => [slack],
    },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Open')).toBeVisible()
    await expect(canvas.getAllByText('Open')).toHaveLength(1)
    await expect(canvas.getByText('Open').closest('tr')).toHaveTextContent('slack')
  },
}
