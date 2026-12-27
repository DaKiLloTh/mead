import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, userEvent, waitFor } from 'storybook/test'
import Updates from './Updates'

const meta: Meta<typeof Updates> = {
  title: 'Views/Updates',
  component: Updates,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof Updates>

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('node')).toBeVisible()
  },
}

export const UpToDate: Story = {
  parameters: { backend: { 'app.App.Outdated': () => [] } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Nothing to update.')).toBeVisible()
  },
}

// Each kind of cask has its own switch, and both are saved.
export const IncludeCasksSwitches: Story = {
  play: async ({ canvas }) => {
    const auto = await canvas.findByLabelText('Include apps that update themselves')
    const latest = canvas.getByLabelText('Include apps marked latest')
    await expect(auto).not.toBeChecked()
    await expect(latest).not.toBeChecked()
    await userEvent.click(latest)
    await expect(latest).toBeChecked()
    await expect(auto).not.toBeChecked()
    // Both are reachable from the keyboard.
    auto.focus()
    await userEvent.keyboard(' ')
    await expect(auto).toBeChecked()
  },
}

export const Preview: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByText('Preview'))
    const needed = await canvas.findByText('icu4c@78')
    await waitFor(() => expect(needed).toBeVisible())
    await expect(canvas.getByText('Snoozed, but needed')).toBeVisible()
  },
}

// The smallest window mead allows, less the sidebar. Names have to stay readable.
export const NarrowWindow: Story = {
  parameters: {
    viewport: { options: { smallest: { name: 'Smallest window', styles: { width: '820px', height: '560px' } } } },
  },
  globals: { viewport: { value: 'smallest' } },
  decorators: [
    (Story) => (
      <div style={{ width: 597 }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas }) => {
    const cell = (await canvas.findByText('node')).closest('td')!
    await expect(window.innerWidth).toBe(820)
    await expect(cell.getBoundingClientRect().width).toBeGreaterThan(150)
    await expect(canvas.getByText('Type')).not.toBeVisible()
  },
}
