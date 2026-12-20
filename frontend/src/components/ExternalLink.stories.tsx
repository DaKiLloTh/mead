import type { Meta, StoryObj } from '@storybook/preact-vite'
import ExternalLink from './ExternalLink'

// Clicking does nothing here: opening the browser is a Wails runtime call,
// which preview.tsx's fake backend ignores.
const meta: Meta<typeof ExternalLink> = {
  title: 'Components/ExternalLink',
  component: ExternalLink,
  argTypes: {
    href: { control: 'text' },
    children: { control: 'text' },
    className: { control: 'text' },
  },
  args: {
    href: 'https://example.com',
    children: 'Visit example.com',
    className: 'link link-primary',
  },
}
export default meta

type Story = StoryObj<typeof ExternalLink>

export const Default: Story = {}
