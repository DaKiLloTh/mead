import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import { securityFocusSignal } from '../context/SecurityFocusSignal'
import { vulnScanSignal, initialVulnScanState } from '../context/VulnScanSignal'
import Security from './Security'
import { expectTablesReadable } from '../test/tableWidth'
import { expectNoA11yViolations } from '../test/axe'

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
    await expect(canvas.getByRole('tab', { name: /trust/i })).toHaveAttribute('aria-selected', 'true')
    await userEvent.keyboard('{ArrowRight}')
    await expect(first).toHaveAttribute('aria-selected', 'true')
  },
}

/** A list of missing dependencies is a focusable, named region. */
export const MissingListIsAFocusableRegion: Story = {
  parameters: { backend: { 'app.App.Missing': () => ['lib-a', 'lib-b', 'lib-c'] } },
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole('tab', { name: /missing/i }))
    await userEvent.click(await canvas.findByRole('button', { name: 'Check for missing dependencies' }))
    const box = await canvas.findByRole('region', { name: 'Missing dependencies' })
    await expect(box).toHaveAttribute('tabindex', '0')
    await expect(box).toHaveTextContent('lib-b')
    await expectNoA11yViolations(canvasElement)
  },
}

/** The Trust tab lists what Homebrew trusts and what it lets in, and has no accessibility violations. */
export const Trust: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole('tab', { name: /trust/i }))
    await expect(await canvas.findByText('hashicorp/tap/terraform')).toBeVisible()
    await expect(canvas.getByRole('tabpanel')).toHaveAccessibleName(/trust/i)
    await expectNoA11yViolations(canvasElement)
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

const two = [
  {
    name: 'wget',
    isCask: false,
    version: '1.24',
    skipped: false,
    patched: [],
    open: [{ id: 'CVE-2026-1111', severity: 'critical', summary: '', aliases: [], fixedVersions: [] }],
  },
  {
    name: 'openssl@3',
    isCask: false,
    version: '3.5.0',
    skipped: false,
    patched: [],
    open: [{ id: 'CVE-2026-0001', severity: 'high', summary: '', aliases: [], fixedVersions: [] }],
  },
]

/** Opened from a notification: scans by itself and shows the one package, with a way back to all. */
export const FocusedFromNotification: Story = {
  parameters: { backend: { 'app.App.ScanVulnerabilities': () => two } },
  beforeEach: () => {
    vulnScanSignal.value = initialVulnScanState
    securityFocusSignal.value = 'wget'
    return () => {
      securityFocusSignal.value = null
      vulnScanSignal.value = initialVulnScanState
    }
  },
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByText('CVE-2026-1111', { exact: false })).toBeVisible()
    await expect(canvas.queryByText('openssl@3')).toBeNull()
    await expect(canvas.getByTestId('security-focus')).toHaveTextContent('Showing wget only.')
    const all = canvas.getByRole('button', { name: 'Show all' })
    all.focus()
    await userEvent.keyboard('{Enter}')
    await expect(await canvas.findByText('openssl@3')).toBeVisible()
  },
}

/** The package was upgraded since the notification. */
export const FocusedNothingOpen: Story = {
  parameters: { backend: { 'app.App.ScanVulnerabilities': () => [{ ...two[0], open: [] }] } },
  beforeEach: () => {
    vulnScanSignal.value = initialVulnScanState
    securityFocusSignal.value = 'wget'
    return () => {
      securityFocusSignal.value = null
      vulnScanSignal.value = initialVulnScanState
    }
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('wget has no open advisories in the last scan.')).toBeVisible()
  },
}

// The width the Meadow panel leaves at a 440px container: columns give way, names wrap.
export const PanelOpen: Story = {
  parameters: {
    backend: {
      'app.App.ScanVulnerabilities': () => [
        {
          name: 'a-rather-long-package-name-with-many-parts@3.14',
          isCask: false,
          version: '3.5.0',
          skipped: false,
          patched: [],
          open: [
            {
              id: 'CVE-2026-0001',
              severity: 'high',
              summary: 'An example advisory with a summary that runs long',
              aliases: [],
              fixedVersions: ['3.5.1'],
            },
          ],
        },
        {
          name: 'openssl@3',
          isCask: false,
          version: '3.5.0',
          skipped: false,
          patched: [],
          open: [
            { id: 'CVE-2026-0002', severity: 'critical', summary: 'Another', aliases: [], fixedVersions: ['3.5.1'] },
          ],
        },
      ],
    },
  },
  decorators: [
    (Story) => (
      <div style={{ width: 440 }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /scan/i }))
    await canvas.findByText('openssl@3')
    await expectTablesReadable(canvasElement)
  },
}
