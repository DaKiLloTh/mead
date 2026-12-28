import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, waitFor } from 'storybook/test'
import Snapshots from './Snapshots'
import { fails } from '../../.storybook/mocks/wailsApi'
import { expectNoA11yViolations } from '../test/axe'
import { fakeSnapshotRestoreDone, fakeSnapshots } from '../test/snapshotFixtures'

const meta: Meta<typeof Snapshots> = {
  title: 'Components/Snapshots',
  component: Snapshots,
  parameters: { backend: {} },
  decorators: [
    (Story) => (
      <div className="max-w-3xl p-6">
        <Story />
      </div>
    ),
  ],
}
export default meta

type Story = StoryObj<typeof Snapshots>

const when = (iso: string) => new Date(iso).toLocaleString()
const oldest = fakeSnapshots[2]

/** The list: when, why, what it lists and what changed since the one before. */
export const List: Story = {
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByText(when(oldest.taken))).toBeVisible()
    await expect(canvas.getByText('Taken by you')).toBeVisible()
    await expect(canvas.getByText('Before Upgrade all')).toBeVisible()
    await expect(canvas.getByText('First snapshot')).toBeVisible()
    await expect(canvas.getByText('No changes')).toBeVisible()
    await expect(canvas.getByText('2 added')).toBeVisible()
    await expect(canvas.getByText(/never sent anywhere/)).toBeVisible()
    await expect(canvas.getByText('/Users/me/Library/Application Support/mead/snapshots')).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

export const Empty: Story = {
  parameters: { backend: { 'app.App.Snapshots': () => [] } },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByText('No snapshots yet')).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Take snapshot' })).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

export const LoadFails: Story = {
  parameters: { backend: { 'app.App.Snapshots': fails('mead has nowhere to keep snapshots on this Mac') } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('alert')).toHaveTextContent('nowhere to keep snapshots')
  },
}

/** Compared with now, in words: added, removed, a different version. */
export const Compare: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    const button = await canvas.findByRole('button', {
      name: `Compare the snapshot from ${when(oldest.taken)} with now`,
    })
    await userEvent.click(button)
    const region = await canvas.findByRole('region', { name: `Snapshot from ${when(oldest.taken)} compared with now` })
    await expect(region).toHaveTextContent('Added since this snapshot: 3')
    await expect(region).toHaveTextContent('Removed since this snapshot: 2')
    await expect(region).toHaveTextContent('Different version now: 2')
    await expect(region).toHaveTextContent('hashicorp/tap')
    await expect(region).toHaveTextContent('golang.go')
    await expect(region).toHaveTextContent('2.50.0 → 2.52.0')
    await expectNoA11yViolations(canvasElement)
  },
}

/** Keyboard: focus a button and press Enter. */
export const CompareWithKeyboard: Story = {
  play: async ({ canvas, userEvent }) => {
    const button = await canvas.findByRole('button', {
      name: `Compare the snapshot from ${when(oldest.taken)} with now`,
    })
    button.focus()
    await userEvent.keyboard('{Enter}')
    await expect(await canvas.findByText('Added since this snapshot: 3')).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(canvas.queryByText('Added since this snapshot: 3')).toBeNull())
  },
}

export const CompareNothingDiffers: Story = {
  parameters: {
    backend: { 'app.App.SnapshotDiff': () => ({ info: oldest, added: [], removed: [], updated: [], same: 55 }) },
  },
  play: async ({ canvas }) => {
    await userClickCompare(canvas)
    await expect(await canvas.findByText('Nothing differs. All 55 entries match.')).toBeVisible()
  },
}

export const CompareFails: Story = {
  parameters: { backend: { 'app.App.SnapshotDiff': fails('Homebrew is not installed') } },
  play: async ({ canvas }) => {
    await userClickCompare(canvas)
    await expect(await canvas.findByRole('alert')).toHaveTextContent('Homebrew is not installed')
  },
}

async function userClickCompare(canvas: { findByRole: (r: 'button', o: { name: string }) => Promise<HTMLElement> }) {
  const button = await canvas.findByRole('button', { name: `Compare the snapshot from ${when(oldest.taken)} with now` })
  button.click()
}

/** The restore preview: what would be installed, and what was added since. Nothing runs yet. */
export const RestorePreview: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole('button', { name: `Restore the snapshot from ${when(oldest.taken)}` })
    )
    const region = await canvas.findByRole('region', { name: `Restore the snapshot from ${when(oldest.taken)}` })
    await expect(region).toHaveTextContent('It never removes anything')
    await expect(region).toHaveTextContent('To install: 1')
    await expect(region).toHaveTextContent('Added since this snapshot: 2')
    await expect(canvas.getByRole('button', { name: 'Install what is missing: 2' })).toBeVisible()
    for (const box of canvas.getAllByRole('checkbox', { name: /ripgrep|iterm2/ })) {
      await expect(box).not.toBeChecked()
    }
    await expect(canvas.getByRole('button', { name: 'Remove selected: 0' })).toBeDisabled()
    await expectNoA11yViolations(canvasElement)
  },
}

/** Removing what was added since is its own step: tick, then press the button. */
export const RemoveWhatWasAdded: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole('button', { name: `Restore the snapshot from ${when(oldest.taken)}` })
    )
    const box = await canvas.findByRole('checkbox', { name: /ripgrep/ })
    box.focus()
    await userEvent.keyboard(' ')
    await expect(box).toBeChecked()
    await expect(canvas.getByRole('button', { name: 'Remove selected: 1' })).toBeEnabled()
  },
}

export const NothingToRestore: Story = {
  parameters: { backend: { 'app.App.PreviewSnapshotRestore': () => fakeSnapshotRestoreDone } },
  play: async ({ canvas }) => {
    await userClickRestore(canvas)
    await expect(await canvas.findByText('Everything in this snapshot is already installed.')).toBeVisible()
  },
}

async function userClickRestore(canvas: { findByRole: (r: 'button', o: { name: string }) => Promise<HTMLElement> }) {
  const button = await canvas.findByRole('button', { name: `Restore the snapshot from ${when(oldest.taken)}` })
  button.click()
}

export const RestoreCannotBePlanned: Story = {
  parameters: {
    backend: {
      'app.App.PreviewSnapshotRestore': fails(
        "snapshot 20261220-090000 can't be restored: line 2 isn't a plain package line"
      ),
    },
  },
  play: async ({ canvas }) => {
    await userClickRestore(canvas)
    await expect(await canvas.findByRole('alert')).toHaveTextContent("can't be restored")
  },
}

/** Many snapshots and long names still fit. */
export const LongNames: Story = {
  parameters: {
    backend: {
      'app.App.SnapshotDiff': () => ({
        info: oldest,
        added: [
          {
            kind: 'brew',
            name: 'some-organisation/some-tap-with-a-long-name/an-extremely-long-formula-name-that-keeps-going',
          },
        ],
        removed: [],
        updated: [],
        same: 3,
      }),
    },
  },
  decorators: [
    (Story) => (
      <div className="max-w-sm p-2">
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas, canvasElement }) => {
    await userClickCompare(canvas)
    await expect(await canvas.findByText(/an-extremely-long-formula-name/)).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}
