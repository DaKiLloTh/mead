import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import EmptyState from './EmptyState'
import { ClockIcon } from './Icons'

const meta: Meta<typeof EmptyState> = {
  title: 'Components/EmptyState',
  component: EmptyState,
  args: {
    children: 'Nothing to show yet.',
  },
}
export default meta

type Story = StoryObj<typeof EmptyState>

export const NoIcon: Story = {}

export const WithIcon: Story = {
  args: {
    icon: ClockIcon,
    children: 'No activity yet.',
  },
}

export const Smug: Story = {
  args: { pose: 'smug', children: 'Everything is up to date.' },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByText('Everything is up to date.')).toBeInTheDocument()
    await expect(canvasElement.querySelector('svg.bee')!.getAttribute('data-pose')).toBe('smug')
  },
}

export const DefaultSmirk: Story = {
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('svg.bee')!.getAttribute('data-pose')).toBe('smirk')
    await expect(canvasElement.querySelector('svg.bee')!.getAttribute('aria-hidden')).toBe('true')
  },
}

/** Pass pose={false} for a plain message; the icon shows instead. */
export const NoBee: Story = {
  args: { pose: false, icon: ClockIcon, children: 'No activity yet.' },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('svg.bee')).toBeNull()
  },
}

export const Dark: Story = {
  render: (args) => (
    <div data-theme="dark" className="bg-base-100 p-4">
      <EmptyState {...args} />
    </div>
  ),
}

export const Light: Story = {
  render: (args) => (
    <div data-theme="light" className="bg-base-100 p-4">
      <EmptyState {...args} />
    </div>
  ),
}
