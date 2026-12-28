import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, waitFor } from 'storybook/test'
import ArmMoveCard from './ArmMoveCard'
import { fails } from '../../.storybook/mocks/wailsApi'
import { expectNoA11yViolations } from '../test/axe'
import { armAllHere, armIntelMac, armNotReady, armPreview, armReady } from '../test/armMoveFixtures'

const meta: Meta<typeof ArmMoveCard> = {
  title: 'Components/ArmMoveCard',
  component: ArmMoveCard,
  parameters: { backend: { 'app.App.ArmMove': () => armReady } },
  decorators: [
    (Story) => (
      <div className="max-w-3xl p-6">
        <Story />
      </div>
    ),
  ],
}
export default meta

type Story = StoryObj<typeof ArmMoveCard>

/** Closed: what was found, and one button. */
export const Found: Story = {
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole('heading', { name: 'Move Homebrew to Apple Silicon' })).toBeVisible()
    await expect(
      canvas.getByText('Homebrew for Intel is installed in /usr/local: 4 formulae, 2 casks, 1 taps.')
    ).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Plan the move' })).toHaveAttribute('aria-expanded', 'false')
    await expectNoA11yViolations(canvasElement)
  },
}

/** Open: the four steps, with arm64 bottle notes and nothing installed yet. */
export const Planned: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Plan the move' }))
    await expect(canvas.getByText('mead uses /opt/homebrew/bin/brew.')).toBeVisible()
    await expect(canvas.getByText('A terminal runs /usr/local/bin/brew first.')).toBeVisible()
    await expect(canvas.getByText(/Your shell reaches the Intel Homebrew first/)).toBeVisible()
    await expect(canvas.getByText('Formulae you installed: 4')).toBeVisible()
    await expect(canvas.getByText('Dependencies Homebrew brings along: 1')).toBeVisible()
    await expect(canvas.getByText('To install: 4')).toBeVisible()
    await expect(canvas.getByText(/With a bottle for this Mac: 1. Built from source, which is slower: 1/)).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Install 4 with Apple Silicon Homebrew' })).toBeEnabled()
    await expect(canvas.getByText('Remove Homebrew from /usr/local')).toBeVisible()
    await expect(canvas.getByText('eval "$(/usr/local/bin/brew shellenv)"')).toBeVisible()
    await expect(canvas.getByText('~/.zprofile', { exact: false })).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

/** Keyboard: focus the button and press Enter to open, and again to close. */
export const KeyboardToggle: Story = {
  play: async ({ canvas, userEvent }) => {
    const button = await canvas.findByRole('button', { name: 'Plan the move' })
    button.focus()
    await userEvent.keyboard('{Enter}')
    await expect(await canvas.findByText('Formulae you installed: 4')).toBeVisible()
    canvas.getByRole('button', { name: 'Hide' }).focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(canvas.queryByText('Formulae you installed: 4')).toBeNull())
  },
}

/** Download size comes from the install preview, on request. */
export const ShowsDownloadSize: Story = {
  parameters: { backend: { 'app.App.ArmMove': () => armReady, 'app.App.PreviewArmMove': () => armPreview } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Plan the move' }))
    await userEvent.click(canvas.getByRole('button', { name: 'Show download size' }))
    await expect(await canvas.findByText('About 215 MB to download and 640 MB on disk.')).toBeVisible()
  },
}

export const SizeFails: Story = {
  parameters: { backend: { 'app.App.ArmMove': () => armReady, 'app.App.PreviewArmMove': fails('offline') } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Plan the move' }))
    await userEvent.click(canvas.getByRole('button', { name: 'Show download size' }))
    await expect(await canvas.findByRole('alert')).toHaveTextContent('offline')
  },
}

/** What the old Homebrew takes up is measured only when asked. */
export const MeasuresTheOldOne: Story = {
  parameters: {
    backend: {
      'app.App.ArmMove': () => armReady,
      'app.App.ArmMoveSize': () => ({ bytes: 4200000000, human: '4.2 GB' }),
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Plan the move' }))
    await userEvent.click(canvas.getByRole('button', { name: 'Show how much space it uses' }))
    await expect(await canvas.findByText('It uses 4.2 GB.')).toBeVisible()
  },
}

/** mead is on the Intel Homebrew: no install, the official installer to copy first. */
export const AppleSiliconHomebrewMissing: Story = {
  parameters: { backend: { 'app.App.ArmMove': () => armNotReady } },
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Plan the move' }))
    await expect(canvas.getByText(/mead is using the Intel Homebrew/)).toBeVisible()
    await expect(canvas.getByText(/HEAD\/install\.sh/)).toBeVisible()
    await expect(canvas.queryByRole('button', { name: /^Install \d/ })).toBeNull()
    await expectNoA11yViolations(canvasElement)
  },
}

export const AlreadyAllHere: Story = {
  parameters: { backend: { 'app.App.ArmMove': () => armAllHere } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Plan the move' }))
    await expect(canvas.getByText('Nothing to install: everything is already here.')).toBeVisible()
    await expect(canvas.queryByRole('button', { name: /^Install \d/ })).toBeNull()
  },
}

export const PlanFails: Story = {
  parameters: { backend: { 'app.App.ArmMove': () => ({ ...armReady, plan: null, planError: 'brew is busy' }) } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Plan the move' }))
    await expect(await canvas.findByRole('alert')).toHaveTextContent('brew is busy')
  },
}

/** Nothing is drawn when there is no Intel Homebrew, or on an Intel Mac. */
export const NothingToMove: Story = {
  parameters: { backend: { 'app.App.ArmMove': () => ({ ...armReady, detected: false }) } },
  play: async ({ canvasElement }) => {
    await new Promise((r) => setTimeout(r, 200))
    await expect(canvasElement.querySelector('section')).toBeNull()
  },
}

export const IntelMac: Story = {
  parameters: { backend: { 'app.App.ArmMove': () => armIntelMac } },
  play: async ({ canvasElement }) => {
    await new Promise((r) => setTimeout(r, 200))
    await expect(canvasElement.querySelector('section')).toBeNull()
  },
}

/** A narrow window and long paths wrap. */
export const Narrow: Story = {
  decorators: [
    (Story) => (
      <div style={{ width: 420 }} className="p-3">
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Plan the move' }))
    await expectNoA11yViolations(canvasElement)
  },
}
