import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import LoadingRow from './LoadingRow'

const meta: Meta<typeof LoadingRow> = {
  title: 'Components/LoadingRow',
  component: LoadingRow,
  args: {
    children: 'Loading…',
  },
}
export default meta

type Story = StoryObj<typeof LoadingRow>

export const Default: Story = {}

export const WithBee: Story = {
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('svg.bee')!.getAttribute('data-pose')).toBe('buzz')
  },
}

export const NoBee: Story = {
  args: { bee: false },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('svg.bee')).toBeNull()
  },
}

export const Dark: Story = {
  render: (args) => (
    <div data-theme="dark" className="bg-base-100 p-4">
      <LoadingRow {...args} />
    </div>
  ),
}

export const Light: Story = {
  render: (args) => (
    <div data-theme="light" className="bg-base-100 p-4">
      <LoadingRow {...args} />
    </div>
  ),
}
