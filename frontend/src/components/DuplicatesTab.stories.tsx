import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import DuplicatesTab from './DuplicatesTab'
import { duplicatesSignal } from '../context/DuplicatesSignal'
import { fails } from '../../.storybook/mocks/wailsApi'
import { expectNoA11yViolations } from '../test/axe'
import { expectTablesReadable } from '../test/tableWidth'

const meta: Meta<typeof DuplicatesTab> = {
  title: 'Components/DuplicatesTab',
  component: DuplicatesTab,
  parameters: { backend: {} },
  beforeEach: () => {
    duplicatesSignal.value = { groups: null, scanning: false, error: null }
  },
  decorators: [
    (Story) => (
      <div className="max-w-4xl p-6">
        <Story />
      </div>
    ),
  ],
}
export default meta

type Story = StoryObj<typeof DuplicatesTab>

const copy = (over: Record<string, unknown>) => ({
  kind: 'formula',
  name: 'x',
  fullName: 'x',
  tap: 'homebrew/core',
  version: '1.0',
  path: '',
  sizeBytes: 50_000_000,
  size: '',
  linked: false,
  neededBy: [] as string[],
  appStore: false,
  removable: true,
  ...over,
})

const docker = {
  id: 'formula-and-cask:docker',
  kind: 'formula-and-cask',
  name: 'docker',
  commands: ['docker'],
  judged: true,
  sizeBytes: 1_760_000_000,
  items: [
    copy({ name: 'docker', fullName: 'docker', version: '28.2.2', linked: true }),
    copy({
      kind: 'cask',
      name: 'docker-desktop',
      fullName: 'Docker Desktop',
      tap: 'homebrew/cask',
      version: '4.42.0',
      sizeBytes: 1_700_000_000,
    }),
  ],
}
const firefox = {
  id: 'manual-copy:firefox:Firefox.app',
  kind: 'manual-copy',
  name: 'Firefox',
  commands: [] as string[],
  judged: true,
  sizeBytes: 640_000_000,
  items: [
    copy({ kind: 'cask', name: 'firefox', fullName: 'Firefox', path: '/Applications/Firefox.app' }),
    copy({
      kind: 'app',
      name: 'Firefox.app',
      fullName: 'Firefox.app',
      tap: '',
      version: '',
      path: '/Users/me/Applications/Firefox.app',
    }),
  ],
}
const node = {
  id: 'versioned-linked:node',
  kind: 'versioned-linked',
  name: 'node',
  commands: [] as string[],
  judged: false,
  sizeBytes: 150_000_000,
  items: [
    copy({ name: 'node', neededBy: ['gh'], removable: false, linked: true }),
    copy({ name: 'node@22', fullName: 'node@22', neededBy: ['neovim'], removable: false, linked: true }),
  ],
}
const longName = {
  ...docker,
  id: 'two-taps:long',
  kind: 'two-taps',
  name: 'a-formula-with-a-very-long-name-that-should-wrap-rather-than-push-the-table-wider',
  items: [
    copy({
      name: 'long',
      fullName: 'acme/internal-tools-with-a-long-tap-name/a-formula-with-a-very-long-name-that-should-wrap',
      tap: 'acme/internal-tools-with-a-long-tap-name',
    }),
    copy({
      name: 'long',
      fullName: 'a-formula-with-a-very-long-name-that-should-wrap-rather-than-push-the-table-wider',
    }),
  ],
}

export const Empty: Story = {
  parameters: { backend: { 'app.App.FindDuplicates': () => [] } },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByText('Nothing is installed twice.')).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

export const Groups: Story = {
  parameters: { backend: { 'app.App.FindDuplicates': () => [docker, firefox, node, longName] } },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole('heading', { name: 'docker' })).toBeVisible()
    await expect(canvas.getByRole('heading', { name: 'Firefox' })).toBeVisible()
    await expect(canvas.getAllByRole('button', { name: /^Keep this one/i }).length).toBeGreaterThan(0)
    await expectNoA11yViolations(canvasElement)
    await expectTablesReadable(canvasElement)
  },
}

/** A group whose copies other formulae need has no Keep button. */
export const CannotJudge: Story = {
  parameters: { backend: { 'app.App.FindDuplicates': () => [node] } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('heading', { name: 'node' })).toBeVisible()
    await expect(canvas.queryAllByRole('button', { name: /^Keep this one/i })).toHaveLength(0)
  },
}

export const ScanFails: Story = {
  parameters: { backend: { 'app.App.FindDuplicates': fails('brew is busy') } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('alert')).toHaveTextContent('brew is busy')
  },
}

/** Keyboard: focus Keep this one and press Enter; the confirm opens (mocked, so it goes ahead). */
export const KeepWithKeyboard: Story = {
  parameters: { backend: { 'app.App.FindDuplicates': () => [docker] } },
  play: async ({ canvas, userEvent }) => {
    await canvas.findByRole('heading', { name: 'docker' })
    const keep = canvas.getAllByRole('button', { name: /^Keep this one/i })[0]
    keep.focus()
    await userEvent.keyboard('{Enter}')
  },
}
