import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, fn, waitFor } from 'storybook/test'
import UntrustedTapNotice from './UntrustedTapNotice'
import { expectNoA11yViolations } from '../test/axe'

const meta: Meta<typeof UntrustedTapNotice> = {
  title: 'Components/UntrustedTapNotice',
  component: UntrustedTapNotice,
  parameters: { backend: {} },
  argTypes: { taps: { control: 'object' }, refusal: { control: 'object' }, onTrusted: { control: false } },
  args: { taps: ['hashicorp/tap'], onTrusted: fn() },
}
export default meta

type Story = StoryObj<typeof UntrustedTapNotice>

export const OneTap: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Trust hashicorp/tap' }))
    await waitFor(() => expect(args.onTrusted).toHaveBeenCalledOnce())
  },
}

export const SeveralTaps: Story = {
  args: { taps: ['hashicorp/tap', 'someone/tools', 'a-longer-name/with-many-packages'] },
}

/** Homebrew named the one cask it refused: trust just that, or all of its tap. */
export const RefusedItem: Story = {
  args: { refusal: { kind: 'cask', name: 'hashicorp/tap/hashicorp-vagrant', tap: 'hashicorp/tap' } },
  play: async ({ canvas, userEvent, args, canvasElement }) => {
    await expect(canvas.getByText(/won't load the cask hashicorp\/tap\/hashicorp-vagrant/)).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Trust all of hashicorp/tap' })).toBeVisible()
    await expectNoA11yViolations(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Trust hashicorp/tap/hashicorp-vagrant' }))
    await waitFor(() => expect(args.onTrusted).toHaveBeenCalledOnce())
  },
}

export const RefusedCommandWithLongNames: Story = {
  args: {
    taps: ['a-very-long-organisation-name/homebrew-internal-developer-tooling'],
    refusal: {
      kind: 'command',
      name: 'a-very-long-organisation-name/homebrew-internal-developer-tooling/deploy-everything-everywhere',
      tap: 'a-very-long-organisation-name/homebrew-internal-developer-tooling',
    },
  },
  play: async ({ canvas, canvasElement }) => {
    await expect(canvas.getByRole('status')).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}
