import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, fn, waitFor } from 'storybook/test'
import DiagnosticsDialog from './DiagnosticsDialog'
import CopyDiagnosticsButton from './CopyDiagnosticsButton'
import { fails, fakeDiagnostics } from '../../.storybook/mocks/wailsApi'

const meta: Meta<typeof DiagnosticsDialog> = {
  title: 'Components/DiagnosticsDialog',
  component: DiagnosticsDialog,
  args: { onClose: fn() },
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof DiagnosticsDialog>

const dialog = (canvas: { getByRole: (r: string, o?: object) => HTMLElement }) => canvas.getByRole('dialog')

/** The text is shown before anything is copied, with what Copy and the issue button do spelled out. */
export const Preview: Story = {
  play: async ({ canvas, args, userEvent }) => {
    const box = await canvas.findByTestId('diagnostics-text')
    await expect(box).toHaveTextContent('Nothing was sent anywhere')
    await expect(box).toHaveTextContent('HOMEBREW_CACHE: ~/Library/Caches/Homebrew')
    await expect(box).not.toHaveTextContent(/\/Users\//)
    await waitFor(async () => expect(canvas.getByText(/Nothing is uploaded/)).toBeVisible())
    await expect(canvas.getByRole('region', { name: 'Diagnostics text' })).toBe(box)
    const issue = canvas.getByRole('link', { name: 'Open a Homebrew issue in your browser' })
    await expect(issue).toHaveAttribute('href', 'https://github.com/Homebrew/brew/issues/new/choose')
    await expect(dialog(canvas)).toHaveAccessibleName('Diagnostics for a Homebrew bug report')
    await userEvent.click(canvas.getByRole('button', { name: 'Close' }))
    await expect(args.onClose).toHaveBeenCalled()
  },
}

export const CopyPutsExactlyTheTextOnTheClipboard: Story = {
  parameters: {
    backend: {
      'app.App.CopyText': (text: unknown) => {
        ;(window as unknown as { __copied?: string }).__copied = String(text)
        return true
      },
    },
  },
  play: async ({ canvas, userEvent }) => {
    await canvas.findByTestId('diagnostics-text')
    await userEvent.click(canvas.getByRole('button', { name: 'Copy' }))
    await waitFor(async () => expect(await canvas.findByRole('button', { name: 'Copied' })).toBeVisible())
    await waitFor(() => expect((window as unknown as { __copied?: string }).__copied).toBe(fakeDiagnostics.text))
  },
}

export const CopyFailsLoudly: Story = {
  parameters: { backend: { 'app.App.CopyText': () => false } },
  play: async ({ canvas, userEvent }) => {
    await canvas.findByTestId('diagnostics-text')
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: () => Promise.reject(new Error('denied')) },
      configurable: true,
    })
    await userEvent.click(canvas.getByRole('button', { name: 'Copy' }))
    await expect(await canvas.findByRole('alert')).toHaveTextContent(/Couldn't copy/)
  },
}

/** Keyboard only: the dialog opens on a focusable preview, Escape closes it. */
export const KeyboardUse: Story = {
  play: async ({ canvas, canvasElement, args, userEvent }) => {
    const box = await canvas.findByTestId('diagnostics-text')
    box.focus()
    await expect(box).toHaveFocus()
    const copy = canvas.getByRole('button', { name: 'Copy' })
    copy.focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(async () => expect(await canvas.findByRole('button', { name: 'Copied' })).toBeVisible())
    // Synthetic keys don't reach the browser's own Escape handling, so send the cancel event it raises.
    canvasElement.querySelector('dialog')!.dispatchEvent(new Event('cancel', { cancelable: true }))
    await expect(args.onClose).toHaveBeenCalled()
  },
}

/** A long log scrolls inside the box instead of growing the dialog. */
export const LongText: Story = {
  parameters: {
    backend: {
      'app.App.Diagnostics': () => ({
        ...fakeDiagnostics,
        text:
          fakeDiagnostics.text +
          '\n' +
          Array.from({ length: 300 }, (_, i) => `output line ${i + 1} ${'x'.repeat(120)}`).join('\n'),
      }),
    },
  },
  play: async ({ canvas }) => {
    const box = await canvas.findByTestId('diagnostics-text')
    await expect(box.scrollHeight).toBeGreaterThan(box.clientHeight)
    await expect(dialog(canvas).getBoundingClientRect().height).toBeLessThanOrEqual(window.innerHeight)
  },
}

export const Failed: Story = {
  parameters: { backend: { 'app.App.Diagnostics': fails('mead no longer has that job') } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('alert')).toHaveTextContent(/no longer has that job/)
    await expect(canvas.getByRole('button', { name: 'Copy' })).toBeDisabled()
  },
}

export const Gathering: Story = {
  parameters: { backend: { 'app.App.Diagnostics': () => new Promise(() => {}) } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('status')).toHaveTextContent('Gathering diagnostics')
    await expect(canvas.getByRole('button', { name: 'Copy' })).toBeDisabled()
  },
}

/** The button that opens it, as it sits next to Run Doctor and in a failed job's toolbar. */
export const ButtonOpensIt: StoryObj<typeof CopyDiagnosticsButton> = {
  render: () => <CopyDiagnosticsButton />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Copy diagnostics' }))
    await waitFor(async () => expect(await canvas.findByTestId('diagnostics-text')).toBeVisible())
    await userEvent.click(canvas.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(canvas.queryByTestId('diagnostics-text')).toBeNull())
  },
}
