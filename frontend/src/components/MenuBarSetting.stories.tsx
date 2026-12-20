import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import MenuBarSetting from './MenuBarSetting'
import { fails } from '../../.storybook/mocks/wailsApi'

const meta: Meta<typeof MenuBarSetting> = {
  title: 'Components/MenuBarSetting',
  component: MenuBarSetting,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof MenuBarSetting>

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('checkbox')).toBeChecked()
  },
}

export const FailsToChange: Story = {
  parameters: { backend: { 'app.App.SetMenuBarEnabled': fails('not allowed') } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('checkbox'))
    await expect(await canvas.findByText(/not allowed/)).toBeVisible()
  },
}

/** Builds without the menu bar app, such as Linux, show nothing. */
export const NotInThisBuild: Story = {
  parameters: { backend: { 'app.App.MenuBarStatus': () => ({ available: false, enabled: false }) } },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('checkbox')).toBeNull()
  },
}
