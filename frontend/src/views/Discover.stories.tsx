import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import Discover from './Discover'

const meta: Meta<typeof Discover> = {
  title: 'Views/Discover',
  component: Discover,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof Discover>

export const Popular: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('node')).toBeVisible()
    await expect(canvas.getByText('visual-studio-code')).toBeVisible()
    await expect(canvas.getByText('527.1K installs')).toBeVisible()
  },
}

export const Trending: Story = {
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByText('node')).toBeVisible()
    await userEvent.click(canvas.getByRole('tab', { name: 'Trending' }))
    await expect(await canvas.findByText('newtool')).toBeVisible()
    await expect(canvas.getByText('+410%')).toBeVisible()
  },
}

export const OnlyCasks: Story = {
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByText('node')).toBeVisible()
    await userEvent.click(canvas.getByRole('tab', { name: 'Casks' }))
    await expect(canvas.queryByText('node')).toBeNull()
    await expect(canvas.getByText('visual-studio-code')).toBeVisible()
  },
}

export const Offline: Story = {
  parameters: {
    backend: {
      'app.App.Discover': () => {
        throw new Error('dial tcp: lookup formulae.brew.sh: no such host')
      },
    },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Couldn't load Discover")).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Try again' })).toBeVisible()
  },
}

export const StaleCopy: Story = {
  parameters: {
    backend: {
      'app.App.Discover': () => ({ stale: true, fetchedAt: '2026-12-20T01:00:00Z', items: [] }),
    },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('status')).toHaveTextContent(/Couldn't reach formulae.brew.sh/)
    await expect(canvas.getByText('Nothing to show.')).toBeVisible()
  },
}

export const TurnedOff: Story = {
  parameters: { backend: { 'app.App.DiscoverEnabled': () => false } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('button', { name: 'Turn on' })).toBeVisible()
    await expect(canvas.queryByRole('tab', { name: 'Trending' })).toBeNull()
  },
}
