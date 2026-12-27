import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import ErrorAlert from './ErrorAlert'

const meta: Meta<typeof ErrorAlert> = {
  title: 'Components/ErrorAlert',
  component: ErrorAlert,
  argTypes: {
    title: { control: 'text' },
    message: { control: 'text' },
    onRetry: { control: false },
    className: { control: 'text' },
  },
  args: {
    title: "Couldn't load installed packages",
    message: 'brew list failed: exit status 1',
  },
  decorators: [
    (Story) => (
      <div className="max-w-2xl">
        <Story />
      </div>
    ),
  ],
}
export default meta

type Story = StoryObj<typeof ErrorAlert>

export const WithRetry: Story = {
  args: { onRetry: () => console.log('[storybook] onRetry') },
}

export const WithoutRetry: Story = {}

export const WithBee: Story = {
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('svg.bee')!.getAttribute('data-pose')).toBe('annoyed')
    await expect(canvasElement.querySelector('svg.bee')!.getAttribute('aria-hidden')).toBe('true')
  },
}

/** Dense places (settings rows, panels) turn the bee off. */
export const NoBee: Story = {
  args: { bee: false },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('svg.bee')).toBeNull()
  },
}

export const Dark: Story = {
  render: (args) => (
    <div data-theme="dark" className="bg-base-100 p-4">
      <ErrorAlert {...args} onRetry={() => {}} />
    </div>
  ),
}

export const Light: Story = {
  render: (args) => (
    <div data-theme="light" className="bg-base-100 p-4">
      <ErrorAlert {...args} onRetry={() => {}} />
    </div>
  ),
}
