import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, fn, userEvent } from 'storybook/test'
import IntelNotice from './IntelNotice'

const meta: Meta<typeof IntelNotice> = {
  title: 'Components/IntelNotice',
  component: IntelNotice,
  args: { onExport: fn(), onDismiss: fn() },
}
export default meta

type Story = StoryObj<typeof IntelNotice>

export const Default: Story = {
  play: async ({ canvas, args }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Export Brewfile' }))
    await expect(args.onExport).toHaveBeenCalledTimes(1)
    await userEvent.click(canvas.getByRole('button', { name: 'Dismiss' }))
    await expect(args.onDismiss).toHaveBeenCalledTimes(1)
  },
}

export const Exporting: Story = {
  args: { exporting: true },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('button', { name: 'Exporting…' })).toBeDisabled()
  },
}

/** The notice can drag the window, but its links and buttons stay clickable. */
export const DragRegion: Story = {
  play: async ({ canvas }) => {
    const region = await canvas.findByRole('region')
    await expect(region).toHaveClass('drag-region')
    await expect(canvas.getByRole('button', { name: 'Export Brewfile' })).toHaveClass('no-drag')
    await expect(canvas.getByRole('button', { name: 'Dismiss' })).toHaveClass('no-drag')
    await expect(canvas.getByRole('link')).toHaveClass('no-drag')
  },
}

/** A narrow window wraps the text and keeps both buttons reachable. */
export const Narrow: Story = {
  decorators: [
    (Story) => (
      <div style={{ width: 420 }}>
        <Story />
      </div>
    ),
  ],
}

export const Dark: Story = {
  render: (args) => (
    <div data-theme="dark" className="bg-base-100">
      <IntelNotice {...args} />
    </div>
  ),
}

export const Light: Story = {
  render: (args) => (
    <div data-theme="light" className="bg-base-100">
      <IntelNotice {...args} />
    </div>
  ),
}
