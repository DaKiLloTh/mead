import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import SnoozeMenu from './SnoozeMenu'

const meta: Meta<typeof SnoozeMenu> = {
  title: 'Components/SnoozeMenu',
  component: SnoozeMenu,
  args: { onSnooze: fn() },
  decorators: [
    (Story) => (
      <div className="p-24 flex justify-end">
        <Story />
      </div>
    ),
  ],
}
export default meta

type Story = StoryObj<typeof SnoozeMenu>

export const Default: Story = {}

/** Enter opens the menu on the first option, arrows move, Enter chooses and Escape returns to the button. */
export const KeyboardUse: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    canvas.getByRole('button').focus()
    await userEvent.keyboard('{Enter}')
    const items = await within(document.body).findAllByRole('menuitem')
    await waitFor(() => expect(items[0]).toHaveFocus())
    await userEvent.keyboard('{ArrowDown}')
    await expect(items[1]).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    await expect(canvas.getByRole('button')).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    const again = await within(document.body).findAllByRole('menuitem')
    await userEvent.keyboard('{ArrowDown}{Enter}')
    await expect(args.onSnooze).toHaveBeenCalledWith(7)
    await expect(again.length).toBe(3)
  },
}
