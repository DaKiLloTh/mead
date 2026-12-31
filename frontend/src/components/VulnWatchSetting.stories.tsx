import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, waitFor } from 'storybook/test'
import VulnWatchSetting from './VulnWatchSetting'
import { fails } from '../../.storybook/mocks/wailsApi'

const meta: Meta<typeof VulnWatchSetting> = {
  title: 'Components/VulnWatchSetting',
  component: VulnWatchSetting,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof VulnWatchSetting>

const on = (hours: number) => ({ 'app.App.VulnWatch': () => ({ on: true, hours, choices: [6, 12, 24, 168] }) })

export const Off: Story = {
  play: async ({ canvas, userEvent }) => {
    const toggle = await canvas.findByRole('checkbox', { name: 'Notify me about new vulnerabilities' })
    await waitFor(() => expect(toggle).toBeEnabled())
    await expect(toggle).not.toBeChecked()
    await expect(canvas.queryByRole('combobox')).toBeNull()
    await expect(canvas.getByTestId('vuln-watch-privacy')).toHaveTextContent('sent to OSV.dev')
    await userEvent.click(canvas.getByRole('button', { name: /^More info/ }))
    await expect(canvas.getByText(/never upgrades anything/)).toBeVisible()
  },
}

export const Daily: Story = {
  parameters: { backend: on(24) },
  play: async ({ canvas }) => {
    const select = await canvas.findByRole('combobox', { name: 'Check' })
    await waitFor(() => expect(select).toHaveValue('24'))
    await expect(canvas.getByRole('checkbox')).toBeChecked()
  },
}

export const TurnsOnAndPicksWeekly: Story = {
  play: async ({ canvas, userEvent }) => {
    const toggle = await canvas.findByRole('checkbox')
    await waitFor(() => expect(toggle).toBeEnabled())
    await userEvent.click(toggle)
    const select = await canvas.findByRole('combobox', { name: 'Check' })
    await userEvent.selectOptions(select, '168')
    await waitFor(() => expect(select).toHaveValue('168'))
  },
}

/** Keyboard only: focus the switch and press Space. */
export const KeyboardToggle: Story = {
  play: async ({ canvas, userEvent }) => {
    const toggle = await canvas.findByRole('checkbox')
    await waitFor(() => expect(toggle).toBeEnabled())
    toggle.focus()
    await userEvent.keyboard(' ')
    await waitFor(() => expect(toggle).toBeChecked())
  },
}

export const FailsToSave: Story = {
  parameters: { backend: { 'app.App.SetVulnWatch': fails('not allowed') } },
  play: async ({ canvas, userEvent }) => {
    const toggle = await canvas.findByRole('checkbox')
    await waitFor(() => expect(toggle).toBeEnabled())
    await userEvent.click(toggle)
    await expect(await canvas.findByText(/not allowed/)).toBeVisible()
    await expect(toggle).not.toBeChecked()
  },
}
