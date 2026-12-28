import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, waitFor } from 'storybook/test'
import SetupChecks from './SetupChecks'
import { fails } from '../../.storybook/mocks/wailsApi'
import { setupErrorSignal, setupReportSignal } from '../context/SetupSignal'
import { setupFine, setupNoBrew, setupTroubled } from '../test/setupFixtures'
import { expectNoA11yViolations } from '../test/axe'

const meta: Meta<typeof SetupChecks> = {
  title: 'Components/SetupChecks',
  component: SetupChecks,
  beforeEach: () => {
    setupReportSignal.value = null
    setupErrorSignal.value = null
  },
  parameters: { backend: {} },
  decorators: [
    (Story) => (
      <div className="max-w-3xl">
        <Story />
      </div>
    ),
  ],
}
export default meta

type Story = StoryObj<typeof SetupChecks>

/** Nothing to report: one line and the passed checks folded away. */
export const AllFine: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    await expect(await canvas.findByRole('heading', { name: 'Setup checks' })).toBeVisible()
    await expect(await canvas.findByText('Nothing needs your attention.')).toBeVisible()
    await userEvent.click(canvas.getByText('Fine or skipped (8)'))
    await expect(canvas.getByText('Administrator account')).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

/** A standard account with Homebrew in ~/homebrew, a bare shell and tools in the way. */
export const Troubled: Story = {
  parameters: { backend: { 'app.App.SetupCheck': () => setupTroubled } },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole('heading', { name: 'Shell setup' })).toBeVisible()
    await expect(canvas.getByRole('heading', { name: 'Administrator account' })).toBeVisible()
    await expect(canvas.getByRole('heading', { name: "Homebrew's folders" })).toBeVisible()
    await expect(canvas.getByRole('heading', { name: 'PATH order' })).toBeVisible()
    await expect(canvas.getByText('/Users/sam/.pyenv/shims')).toBeVisible()
    await expect(canvas.getByText('macOS system tools')).toBeVisible()
    await expect(canvas.getByText('eval "$(/Users/sam/homebrew/bin/brew shellenv)"')).toBeVisible()
    await expect(canvas.getByText('+28 more')).toBeVisible()
    // Every card says its status in words, not only in colour.
    await expect(canvas.getAllByText('Check').length).toBeGreaterThan(3)
    await expect(canvas.getByText('Fix')).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

/** Copying a command gives it back as "Copied" and sends it to the clipboard. */
export const CopyACommand: Story = {
  parameters: {
    backend: { 'app.App.SetupCheck': () => setupTroubled, 'app.App.CopyText': () => true },
  },
  play: async ({ canvas, userEvent }) => {
    const button = await canvas.findByRole('button', { name: 'Copy: The line to add' })
    await userEvent.click(button)
    await waitFor(() => expect(button).toHaveTextContent('Copied'))
  },
}

/** No Homebrew, on an account that isn't an administrator. */
export const NoHomebrew: Story = {
  parameters: { backend: { 'app.App.SetupCheck': () => setupNoBrew } },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole('heading', { name: 'Homebrew' })).toBeVisible()
    await expect(
      canvas.getByText(/this account isn't an administrator, which Homebrew's standard installer needs/)
    ).toBeVisible()
    await expect(canvas.getByText(/tarball\/main/)).toBeVisible()
    await expect(canvas.getByText('Fix')).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

/** The check itself failed. */
export const CheckFailed: Story = {
  parameters: { backend: { 'app.App.SetupCheck': fails('the shell did not answer') } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Couldn't check the setup")).toBeVisible()
    await expect(canvas.getByText(/the shell did not answer/)).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Check again' })).toBeEnabled()
  },
}

/** A narrow window: long paths and commands wrap instead of overflowing. */
export const Narrow: Story = {
  parameters: { backend: { 'app.App.SetupCheck': () => setupTroubled } },
  decorators: [
    (Story) => (
      <div style={{ width: 420 }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas, canvasElement }) => {
    await canvas.findByText('/Users/sam/.pyenv/shims')
    const section = canvasElement.querySelector('section')!
    await expect(section.scrollWidth).toBeLessThanOrEqual(section.clientWidth)
  },
}

/** Checking again after a fix swaps the cards for the all-clear. */
export const CheckAgainAfterAFix: Story = {
  parameters: {
    backend: {
      'app.App.SetupCheck': (() => {
        let n = 0
        return () => (n++ === 0 ? setupTroubled : setupFine)
      })(),
    },
  },
  play: async ({ canvas, userEvent }) => {
    await canvas.findByRole('heading', { name: 'Shell setup' })
    await userEvent.click(canvas.getByRole('button', { name: 'Check again' }))
    await expect(await canvas.findByText('Nothing needs your attention.')).toBeVisible()
  },
}
