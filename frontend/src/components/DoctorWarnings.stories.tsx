import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, fn } from 'storybook/test'
import DoctorWarnings from './DoctorWarnings'

const meta: Meta<typeof DoctorWarnings> = {
  title: 'Components/DoctorWarnings',
  component: DoctorWarnings,
  args: {
    busy: false,
    onFix: fn(),
    warnings: [
      {
        text: 'Broken symlinks were found:\n  /opt/homebrew/lib/libold.dylib\n\nRemove them with `brew cleanup`',
        check: 'check_for_broken_symlinks',
        fix: { kind: 'cleanup', names: [] },
      },
      {
        text: 'Another `brew` shadows this Homebrew installation in your PATH:\n  /usr/local/bin/brew',
        check: 'check_brew_path',
      },
      {
        text: 'Some new warning with a very long line that keeps going '.repeat(8),
        check: '',
      },
    ],
  },
}
export default meta

type Story = StoryObj<typeof DoctorWarnings>

export const Default: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByText(/point to files that no longer exist/)).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Fix' }))
    await expect(args.onFix).toHaveBeenCalledTimes(1)
  },
}

export const Busy: Story = {
  args: { busy: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('button', { name: 'Fix' })).toBeDisabled()
  },
}

/** Homebrew's own text opens under each card. */
export const HomebrewText: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getAllByText("Homebrew's text")[0])
    await expect(canvas.getByText(/libold.dylib/)).toBeVisible()
  },
}
