import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, fn, waitFor } from 'storybook/test'
import SetupChecklist from './SetupChecklist'
import { setupChecklistOpenSignal, setupErrorSignal, setupReportSignal } from '../context/SetupSignal'
import { setupFine, setupTroubled } from '../test/setupFixtures'
import { expectNoA11yViolations } from '../test/axe'

const seen = fn()

const meta: Meta<typeof SetupChecklist> = {
  title: 'Components/SetupChecklist',
  component: SetupChecklist,
  beforeEach: () => {
    seen.mockClear()
    setupReportSignal.value = null
    setupErrorSignal.value = null
    setupChecklistOpenSignal.value = true
  },
  parameters: { backend: { 'app.App.MarkSetupChecklistSeen': () => seen() } },
}
export default meta

type Story = StoryObj<typeof SetupChecklist>

/** The dialog fades in, so wait until it can be used. */
async function shown(canvas: { findByRole: (r: string, o: { name: string }) => Promise<HTMLElement> }) {
  const dialog = await canvas.findByRole('dialog', { name: 'A quick look at your Homebrew setup' })
  await waitFor(() => expect(getComputedStyle(dialog).opacity).toBe('1'))
  const box = dialog.querySelector('.modal-box') as HTMLElement
  await waitFor(() => expect(getComputedStyle(box).opacity).toBe('1'))
  return dialog
}

/** First launch on a standard account: what needs a look, with commands to copy. */
export const FirstRun: Story = {
  parameters: { backend: { 'app.App.SetupCheck': () => setupTroubled } },
  play: async ({ canvas, canvasElement }) => {
    await shown(canvas)
    await expect(await canvas.findByRole('heading', { name: 'Shell setup' })).toBeVisible()
    await expect(canvas.getByText(/mead only reads here/)).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

/** Close remembers it was shown. */
export const Closing: Story = {
  parameters: { backend: { 'app.App.SetupCheck': () => setupFine } },
  play: async ({ canvas, userEvent }) => {
    await shown(canvas)
    await userEvent.click(await canvas.findByRole('button', { name: 'Close' }))
    await waitFor(() => expect(setupChecklistOpenSignal.value).toBe(false))
    await waitFor(() => expect(seen).toHaveBeenCalled())
  },
}

/** Escape closes it too. */
export const EscapeCloses: Story = {
  parameters: { backend: { 'app.App.SetupCheck': () => setupFine } },
  play: async ({ canvas }) => {
    const dialog = await shown(canvas)
    await canvas.findByText('Nothing needs your attention.')
    // Synthetic keys don't reach the browser's own Escape handling, so send the cancel event it raises.
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }))
    await waitFor(() => expect(setupChecklistOpenSignal.value).toBe(false))
    await waitFor(() => expect(seen).toHaveBeenCalled())
  },
}
