import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, waitFor, within } from 'storybook/test'
import Installed from './Installed'
import { fails, fakePackage } from '../../.storybook/mocks/wailsApi'
import { expectTablesReadable } from '../test/tableWidth'

const meta: Meta<typeof Installed> = {
  title: 'Views/Installed',
  component: Installed,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof Installed>

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('git')).toBeVisible()
  },
}

/** A deprecated package says why and what to use instead, right in its row. */
export const DeprecatedRowNotice: Story = {
  play: async ({ canvas }) => {
    const row = (await canvas.findByText('old-tool')).closest('tr') as HTMLElement
    const notice = within(row).getByTestId('deprecation-notice')
    await expect(notice).toBeVisible()
    await expect(notice).toHaveTextContent('Deprecated: nobody maintains it any more. Use new-tool.')
    await expect(
      within((await canvas.findByText('git')).closest('tr') as HTMLElement).queryByTestId('deprecation-notice')
    ).toBeNull()
  },
}

/** Every row checkbox is named after its package, and the header one selects all. */
export const CheckboxesAreNamed: Story = {
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByText('git')).toBeVisible()
    const row = canvas.getByRole('checkbox', { name: 'Select git' })
    await userEvent.click(row)
    await expect(row).toBeChecked()
    await userEvent.click(canvas.getByRole('checkbox', { name: 'Select all' }))
    await expect(canvas.getAllByRole('checkbox').every((c) => (c as HTMLInputElement).checked)).toBe(true)
  },
}

/** The filter tabs are one tab stop; arrows move and select. */
export const FilterTabsKeyboard: Story = {
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByText('git')).toBeVisible()
    const all = canvas.getByRole('tab', { name: /^All/ })
    all.focus()
    await userEvent.keyboard('{ArrowRight}')
    const formulae = canvas.getByRole('tab', { name: /^Formulae/ })
    await expect(formulae).toHaveAttribute('aria-selected', 'true')
    await expect(document.activeElement).toBe(formulae)
    await expect(canvas.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', formulae.id)
  },
}

export const Empty: Story = {
  parameters: { backend: { 'app.App.ListInstalled': () => [] } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('No packages match.')).toBeVisible()
    await expect(canvas.queryByRole('table')).toBeNull()
  },
}

// Casks can be pinned too. One that updates itself says it may still update.
export const PinnedCask: Story = {
  parameters: {
    backend: {
      'app.App.ListInstalled': () => [
        fakePackage('slack', true, { autoUpdates: true, pinned: true }),
        fakePackage('iterm2', true),
      ],
    },
  },
  play: async ({ canvas }) => {
    const row = (await canvas.findByText('slack')).closest('tr')!
    await expect(row.querySelector('button[title="Unpin"]')).toBeTruthy()
    const other = (await canvas.findByText('iterm2')).closest('tr')!
    await expect(other.querySelector('button[title="Pin"]')).toBeTruthy()
  },
}

export const LoadError: Story = {
  parameters: { backend: { 'app.App.ListInstalled': fails('brew list failed') } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/brew list failed/)).toBeVisible()
  },
}

// The smallest window mead allows, less the sidebar. Names have to stay readable.
export const NarrowWindow: Story = {
  parameters: {
    viewport: { options: { smallest: { name: 'Smallest window', styles: { width: '820px', height: '560px' } } } },
  },
  globals: { viewport: { value: 'smallest' } },
  decorators: [
    (Story) => (
      <div style={{ width: 597 }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas }) => {
    const cell = (await canvas.findByText('git')).closest('td')!
    await expect(window.innerWidth).toBe(820)
    await expect(cell.getBoundingClientRect().width).toBeGreaterThan(150)
    await expect(canvas.getByText('Type')).not.toBeVisible()
  },
}

// The same window at Extra Large text (20px root), where the sidebar and every rem
// column take more room. The Name column keeps a readable width, the Type and Status
// columns give way, and the status badges move under the name.
export const NarrowXL: Story = {
  parameters: {
    backend: {
      'app.App.ListInstalled': () => [
        fakePackage('git', false, { outdated: true, pinned: true }),
        fakePackage('slack', true, { autoUpdates: true }),
      ],
    },
  },
  beforeEach: () => {
    const root = document.documentElement
    const before = root.style.fontSize
    root.style.fontSize = '20px'
    return () => {
      root.style.fontSize = before
    }
  },
  decorators: [
    (Story) => (
      <div style={{ width: 620 }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas }) => {
    const cell = (await canvas.findByText('git')).closest('td')!
    await expect(cell.getBoundingClientRect().width).toBeGreaterThan(200)
    await expect(canvas.getByText('Type')).not.toBeVisible()
    await expect(canvas.getByText('Status')).not.toBeVisible()
    await expect(within(cell).getByText('outdated')).toBeVisible()
    await expect(within(cell).getByText('pinned')).toBeVisible()
  },
}

/** Each row can add its package to the Brewfile mead keeps, or take it out. */
export const BrewfileButtons: Story = {
  parameters: {
    backend: {
      'app.App.ListInstalled': () => [fakePackage('node', false), fakePackage('wget', false)],
      'app.App.BrewfileEntries': () => [{ kind: 'brew', name: 'node' }],
    },
  },
  play: async ({ canvas }) => {
    const listed = (await canvas.findByText('node')).closest('tr')!
    await waitFor(() => expect(listed.querySelector('button[title="Remove from Brewfile"]')).toBeTruthy())
    const other = (await canvas.findByText('wget')).closest('tr')!
    await expect(other.querySelector('button[title="Add to Brewfile"]')).toBeTruthy()
  },
}

/** A Brewfile entry for a tap's package does not count for a core package with the same name, and the other way round. */
export const BrewfileTapNames: Story = {
  parameters: {
    backend: {
      'app.App.ListInstalled': () => [
        { ...fakePackage('terraform', false), tap: 'hashicorp/tap' },
        { ...fakePackage('node', false), tap: 'homebrew/core' },
        { ...fakePackage('wget', false), tap: 'homebrew/core' },
      ],
      'app.App.BrewfileEntries': () => [
        { kind: 'brew', name: 'hashicorp/tap/terraform' },
        { kind: 'brew', name: 'other/tap/node' },
        { kind: 'brew', name: 'homebrew/core/wget' },
      ],
    },
  },
  play: async ({ canvas }) => {
    const row = async (name: string) => (await canvas.findByText(name)).closest('tr')!
    const tf = await row('terraform')
    await waitFor(() => expect(tf.querySelector('button[title="Remove from Brewfile"]')).toBeTruthy())
    const wget = await row('wget')
    await waitFor(() => expect(wget.querySelector('button[title="Remove from Brewfile"]')).toBeTruthy())
    const node = await row('node')
    await expect(node.querySelector('button[title="Add to Brewfile"]')).toBeTruthy()
  },
}

// The width the Meadow panel leaves at a 440px container: columns give way, names wrap.
export const PanelOpen: Story = {
  parameters: {
    backend: {
      'app.App.ListInstalled': () => [
        fakePackage('git', false, { outdated: true, pinned: true }),
        fakePackage('a-rather-long-package-name-with-many-parts@3.14', false, { outdated: true }),
        fakePackage('slack', true, { autoUpdates: true }),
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
  play: async ({ canvas, canvasElement }) => {
    await canvas.findByText('git')
    await expectTablesReadable(canvasElement)
  },
}
