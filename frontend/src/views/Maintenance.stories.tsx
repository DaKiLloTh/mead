import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import Maintenance from './Maintenance'
import { setupErrorSignal, setupReportSignal } from '../context/SetupSignal'
import { setupTroubled } from '../test/setupFixtures'
import { expectTablesReadable } from '../test/tableWidth'
import { expectNoA11yViolations } from '../test/axe'

const meta: Meta<typeof Maintenance> = {
  title: 'Views/Maintenance',
  component: Maintenance,
  beforeEach: () => {
    setupReportSignal.value = null
    setupErrorSignal.value = null
  },
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof Maintenance>

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Maintenance')).toBeVisible()
  },
}

export const Repair: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('tab', { name: 'Repair' }))
    await expect(await canvas.findByRole('button', { name: 'Repair taps' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Reset' })).toBeVisible()
    await expect(await canvas.findByRole('option', { name: 'hashicorp/tap' })).toBeInTheDocument()
  },
}

/** An Intel Mac sees its outlook above the doctor. */
export const IntelOutlook: Story = {
  parameters: {
    backend: {
      'app.App.MacOutlook': () => ({
        arch: 'x86_64',
        macos: '14.7.1',
        macosName: 'Sonoma',
        bottleTag: 'sonoma',
        status: 'intel',
        relevant: true,
        events: [{ kind: 'intelStops', date: '2027-09-01' }],
        checked: 40,
        builtFromSource: [{ name: 'terraform', version: '1.5.7' }],
        noBottle: [{ name: 'terraform', version: '1.5.7' }],
        atRisk: [{ name: 'wget', version: '1.25' }],
      }),
    },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('heading', { name: "Your Mac's outlook" })).toBeVisible()
    await expect(canvas.getByRole('button', { name: /Run doctor/ })).toBeVisible()
  },
}

/** Setup checks sit below the doctor and show what needs a look on this Mac. */
export const SetupChecks: Story = {
  parameters: { backend: { 'app.App.SetupCheck': () => setupTroubled } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('region', { name: 'Setup checks' })).toBeVisible()
    await expect(await canvas.findByRole('heading', { name: 'Shell setup' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: /Run doctor/ })).toBeVisible()
  },
}

/** A package that lost a library in an upgrade. */
export const BrokenPackages: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('tab', { name: 'Repair' }))
    await userEvent.click(await canvas.findByRole('button', { name: 'Check for broken packages' }))
    await expect(await canvas.findByText('ffmpeg')).toBeVisible()
    await expect(canvas.getByText('/opt/homebrew/opt/x265/lib/libx265.215.dylib')).toBeVisible()
  },
}

/** Each brew doctor warning is a card with an explanation, and a fix only where one is safe. */
export const Doctor: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: /Run doctor/ }))
    await expect(await canvas.findByText(/aren't linked into Homebrew's folders/)).toBeVisible()
    await expect(canvas.getByText(/bin folder isn't in your PATH/)).toBeVisible()
    await expect(canvas.getByText(/has no plain explanation/)).toBeVisible()
    // The banner carries the count, once.
    await expect(canvas.getByRole('heading', { name: /Homebrew found 3 problems/ })).toBeVisible()
    // Only the unlinked keg has a fix.
    await expect(canvas.getAllByRole('button', { name: 'Fix' })).toHaveLength(1)
  },
}

/** Fixing runs the command and checks again (the mock confirm always agrees). */
export const DoctorFix: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: /Run doctor/ }))
    await userEvent.click(await canvas.findByRole('button', { name: 'Fix' }))
    await expect(await canvas.findByRole('button', { name: 'Fix' })).toBeEnabled()
  },
}

/** The Brewfile tab opens with the Brewfile mead keeps. */
export const Brewfile: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('tab', { name: 'Brewfile' }))
    await expect(await canvas.findByText('/Users/me/.Brewfile')).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Compare' })).toBeVisible()
  },
}

/** The Config output scrolls, so the keyboard can reach it and a screen reader hears what it is. */
export const ConfigBoxIsAFocusableRegion: Story = {
  parameters: { backend: { 'app.App.Config': () => `HOMEBREW_PREFIX: /opt/homebrew\n${'x'.repeat(400)}` } },
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(await canvas.findByRole('tab', { name: 'Config' }))
    const box = await canvas.findByRole('region', { name: 'Homebrew configuration' })
    await expect(box).toHaveAttribute('tabindex', '0')
    await expect(box.scrollWidth).toBeGreaterThan(box.clientWidth)
    box.focus()
    await expect(box).toHaveFocus()
    await expectNoA11yViolations(canvasElement)
  },
}

/** Export and import a bundle for a new Mac, from its own tab. */
export const MoveToNewMac: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('tab', { name: 'Move to a new Mac' }))
    await expect(await canvas.findByRole('button', { name: 'Save bundle…' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Open a bundle…' })).toBeVisible()
  },
}

// The width the Meadow panel leaves at a 440px container: columns give way, names wrap.
export const PanelOpen: Story = {
  decorators: [
    (Story) => (
      <div style={{ width: 440 }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(await canvas.findByRole('tab', { name: /cleanup/i }))
    await canvas.findByText('node')
    await expectTablesReadable(canvasElement)
  },
}
