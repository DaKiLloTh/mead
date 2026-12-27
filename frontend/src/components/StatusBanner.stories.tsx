import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import StatusBanner from './StatusBanner'
import SummaryStat from './SummaryStat'

const meta: Meta<typeof StatusBanner> = { title: 'Components/StatusBanner', component: StatusBanner }
export default meta
type Story = StoryObj<typeof StatusBanner>

export const Idle: Story = {
  args: {
    tone: 'idle',
    title: 'Check your packages',
    pose: 'guard',
    children: 'Looks every installed formula up on OSV.dev.',
    actions: (
      <button type="button" className="btn btn-sm btn-primary">
        Scan
      </button>
    ),
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('heading', { name: 'Check your packages' })).toBeVisible()
  },
}

export const AllClear: Story = { args: { tone: 'ok', title: 'No known vulnerabilities', pose: 'guard' } }
export const Warning: Story = { args: { tone: 'warn', title: '3 warnings', children: 'brew doctor found problems.' } }
export const Bad: Story = {
  args: {
    tone: 'bad',
    title: 'Stung by 2 vulnerabilities',
    pose: 'guard',
    children: 'A very long explanation that wraps onto a second line so the layout can be checked at narrow widths.',
  },
}

export const Stats: Story = {
  render: () => (
    <div className="grid grid-cols-4 gap-3">
      <SummaryStat label="Affected" value={2} tone="bad" hint="of 41 checked" />
      <SummaryStat label="Patched" value={5} tone="ok" />
      <SummaryStat label="Warnings" value={3} tone="warn" />
      <SummaryStat label="Checked" value={41} />
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Affected')).toBeVisible()
  },
}
