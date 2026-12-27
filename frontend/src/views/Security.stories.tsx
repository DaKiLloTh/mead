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

/** One tab stop, arrow keys and Home/End move and select, and the panel follows. */
export const TabsKeyboard: Story = {
  play: async ({ canvas, userEvent }) => {
    const first = canvas.getByRole('tab', { name: /vulnerabilities/i })
    await expect(first).toHaveAttribute('aria-selected', 'true')
    await expect(canvas.getAllByRole('tab').filter((t) => t.tabIndex === 0)).toHaveLength(1)
    first.focus()
    await userEvent.keyboard('{ArrowRight}')
    const verify = canvas.getByRole('tab', { name: /verify/i })
    await expect(verify).toHaveAttribute('aria-selected', 'true')
    await expect(document.activeElement).toBe(verify)
    await expect(canvas.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', verify.id)
    await userEvent.keyboard('{End}')
    await expect(canvas.getByRole('tab', { name: /missing/i })).toHaveAttribute('aria-selected', 'true')
    await userEvent.keyboard('{ArrowRight}')
    await expect(first).toHaveAttribute('aria-selected', 'true')
  },
}

/** The OSV.dev link in the description has its text inside the anchor. */
export const VulnerabilityLinkHasText: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('link', { name: 'OSV.dev' })).toHaveAttribute('href', 'https://osv.dev')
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

/** Before a scan the guard bee banner offers the scan; after one it names what was found. */
export const Banner: Story = {
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByRole('heading', { name: "Check what's installed" })).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: /scan/i }))
    await expect(await canvas.findByRole('heading', { name: 'Known vulnerabilities found' })).toBeVisible()
    await expect(canvas.getByText('Affected')).toBeVisible()
  },
}
