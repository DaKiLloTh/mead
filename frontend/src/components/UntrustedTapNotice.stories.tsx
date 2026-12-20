import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, fn, waitFor } from 'storybook/test'
import UntrustedTapNotice from './UntrustedTapNotice'

const meta: Meta<typeof UntrustedTapNotice> = {
  title: 'Components/UntrustedTapNotice',
  component: UntrustedTapNotice,
  parameters: { backend: {} },
  argTypes: { taps: { control: 'object' }, onTrusted: { control: false } },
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
