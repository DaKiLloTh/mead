import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import Security from './Security'

const meta: Meta<typeof Security> = {
  title: 'Views/Security',
  component: Security,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof Security>

export const Default: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /scan/i }))
    await expect(await canvas.findByText('openssl@3')).toBeVisible()
  },
}

/** An upgrade, then the second scan that shows the package is clear. */
export const UpgradeVulnerable: Story = {
  parameters: {
    backend: {
      'app.App.Outdated': () => [
        { name: 'openssl@3', isCask: false, installedVersions: ['3.5.0'], currentVersion: '3.5.1', pinned: false },
      ],
      'app.App.RescanVulnerabilities': () => [
        { name: 'openssl@3', isCask: false, version: '3.5.1', skipped: false, patched: [], open: [] },
      ],
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /scan/i }))
    await userEvent.click(await canvas.findByRole('button', { name: 'Upgrade' }))
    await expect(await canvas.findByText('No known vulnerabilities left in: openssl@3')).toBeVisible()
  },
}

/** Checking packages against Homebrew's signed build records. */
export const Verify: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('tab', { name: /verify/i }))
    await userEvent.click(canvas.getByRole('button', { name: 'Verify packages' }))
    await expect(await canvas.findByText('oddtool')).toBeVisible()
    await expect(canvas.getByText('2 of 3 verified')).toBeVisible()
  },
}
