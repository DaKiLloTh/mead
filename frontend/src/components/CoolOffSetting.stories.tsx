import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, waitFor } from 'storybook/test'
import CoolOffSetting from './CoolOffSetting'
import { fails } from '../../.storybook/mocks/wailsApi'

const meta: Meta<typeof CoolOffSetting> = {
  title: 'Components/CoolOffSetting',
  component: CoolOffSetting,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof CoolOffSetting>

export const Off: Story = {
  play: async ({ canvas, userEvent }) => {
    const select = await canvas.findByRole('combobox')
    await waitFor(() => expect(select).toHaveValue('0'))
    await userEvent.click(canvas.getByRole('button', { name: /^More info/ }))
    await expect(canvas.getByText(/never upgrades on its own/)).toBeVisible()
  },
}

export const ThreeDays: Story = {
  parameters: { backend: { 'app.App.CoolOffDays': () => 3 } },
  play: async ({ canvas }) => {
    await waitFor(async () => expect(await canvas.findByRole('combobox')).toHaveValue('3'))
  },
}

export const ChoosesAWait: Story = {
  play: async ({ canvas, userEvent }) => {
    const select = await canvas.findByRole('combobox')
    await waitFor(() => expect(select).toBeEnabled())
    await userEvent.selectOptions(select, '7')
    await waitFor(() => expect(select).toHaveValue('7'))
  },
}

export const FailsToSave: Story = {
  parameters: { backend: { 'app.App.SetCoolOffDays': fails('not allowed') } },
  play: async ({ canvas, userEvent }) => {
    const select = await canvas.findByRole('combobox')
    await waitFor(() => expect(select).toBeEnabled())
    await userEvent.selectOptions(select, '7')
    await expect(await canvas.findByText(/not allowed/)).toBeVisible()
  },
}
