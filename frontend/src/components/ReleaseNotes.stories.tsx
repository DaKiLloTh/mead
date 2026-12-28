import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import ReleaseNotes from './ReleaseNotes'
import { fails } from '../../.storybook/mocks/wailsApi'

const meta: Meta<typeof ReleaseNotes> = {
  title: 'Components/ReleaseNotes',
  component: ReleaseNotes,
  args: { name: 'node', isCask: false },
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof ReleaseNotes>

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Node 24.2.0')).toBeVisible()
    await expect(canvas.getByText(/Faster startup/)).toBeVisible()
    await expect(canvas.getByText('Read more on GitHub')).toBeVisible()
  },
}

const release = (tag: string, body: string) => ({ tag, name: tag, body, url: 'u', published: '2026-11-20T10:00:00Z' })

/** Long text scrolls inside its own box instead of stretching the page. */
export const LongNotes: Story = {
  parameters: {
    backend: {
      'app.App.ReleaseNotes': () => ({
        repo: 'example/node',
        url: 'https://github.com/example/node/releases',
        releases: [
          release(
            'v2.0.0',
            Array.from({ length: 80 }, (_, i) => `- change number ${i + 1} with a fairly long description of it`).join(
              '\n'
            )
          ),
          release('v1.9.0', 'A-very-long-unbroken-line-' + 'x'.repeat(200)),
        ],
      }),
    },
  },
  play: async ({ canvas }) => {
    const box = (await canvas.findByText(/change number 80/)).closest('pre')!
    await expect(box.scrollHeight).toBeGreaterThan(box.clientHeight)
    await expect(canvas.getByText('v1.9.0')).toBeVisible()
    await expect(box.getBoundingClientRect().height).toBeLessThanOrEqual(260)
  },
}

export const NoReleases: Story = {
  parameters: {
    backend: {
      'app.App.ReleaseNotes': () => ({
        repo: 'example/node',
        url: 'https://github.com/example/node/releases',
        releases: [],
      }),
    },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('No release notes were found for this update.')).toBeVisible()
    await expect(canvas.getByRole('link', { name: /Read more on GitHub/ })).toBeVisible()
  },
}

export const NotOnGitHub: Story = {
  parameters: {
    backend: { 'app.App.ReleaseNotes': () => ({ repo: '', url: 'https://example.com', releases: [] }) },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/doesn't publish release notes on GitHub/)).toBeVisible()
    await expect(canvas.getByRole('link', { name: /Open the homepage/ })).toBeVisible()
  },
}

export const FetchFailed: Story = {
  parameters: { backend: { 'app.App.ReleaseNotes': fails('GitHub has limited requests from this Mac for now') } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/Couldn't get the release notes.*limited requests/)).toBeVisible()
  },
}

export const RateLimited: Story = {
  parameters: {
    backend: {
      'app.App.ReleaseNotes': () => ({
        repo: 'example/node',
        url: 'https://github.com/example/node/releases',
        releases: [],
        rateLimited: true,
      }),
    },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByTestId('release-notes-limited')).toHaveTextContent(
      /limited requests.*raises the limit/
    )
    await expect(canvas.getByRole('button', { name: 'Add a token in Settings' })).toBeVisible()
    await expect(canvas.getByRole('link', { name: /Read more on GitHub/ })).toBeVisible()
  },
}

/** With a token already saved, there is nothing to add: it just says to try later. */
export const RateLimitedWithAToken: Story = {
  parameters: {
    backend: {
      'app.App.ReleaseNotes': () => ({ repo: 'example/node', url: 'u', releases: [], rateLimited: true }),
      'app.App.GitHubTokenStatus': () => ({ saved: true, last4: 'ab12' }),
    },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/Try again later/)).toBeVisible()
    await expect(canvas.queryByRole('button', { name: 'Add a token in Settings' })).toBeNull()
  },
}
