import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, waitFor } from 'storybook/test'
import MoveToNewMac from './MoveToNewMac'
import { fails, storyMovePlan } from '../../.storybook/mocks/wailsApi'
import { expectNoA11yViolations } from '../test/axe'

const meta: Meta<typeof MoveToNewMac> = {
  title: 'Components/MoveToNewMac',
  component: MoveToNewMac,
  parameters: { backend: {} },
  decorators: [
    (Story) => (
      <div className="max-w-2xl p-6">
        <Story />
      </div>
    ),
  ],
}
export default meta

type Story = StoryObj<typeof MoveToNewMac>

/** The export lists exactly what the bundle holds, with counts from this Mac. */
export const Export: Story = {
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole('heading', { name: 'Move to a new Mac' })).toBeVisible()
    const list = await canvas.findByRole('list', { name: 'What the bundle holds' })
    await waitFor(() => expect(list).toHaveTextContent('Packages with tags'))
    await expect(list).toHaveTextContent('Pinned packages')
    await expect(canvas.getByText(/Left out: your history/)).toBeVisible()
    await expect(canvas.getByText(/also asks the other package managers.*VS Code, cargo, npm, go and uv/)).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

export const SavesTheBundle: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Save bundle…' }))
    await expect(await canvas.findByText(/Saved to \/Users\/me\/Desktop\/mead-move.zip/)).toBeVisible()
  },
}

/** Without mead's data the list shrinks to the Brewfile. */
export const WithoutData: Story = {
  play: async ({ canvas, userEvent }) => {
    const list = await canvas.findByRole('list', { name: 'What the bundle holds' })
    await waitFor(() => expect(list).toHaveTextContent('Packages with tags'))
    await userEvent.click(canvas.getByRole('checkbox', { name: /Include mead's data/ }))
    await waitFor(() => expect(list).not.toHaveTextContent('Packages with tags'))
    await expect(list).toHaveTextContent('Brewfile')
  },
}

export const ExportFails: Story = {
  parameters: { backend: { 'app.App.ExportMoveBundle': fails('Homebrew is not installed') } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Save bundle…' }))
    await expect(await canvas.findByRole('alert')).toHaveTextContent('Homebrew is not installed')
  },
}

/** A bundle from an Intel Mac, opened on Apple silicon: what installs, what is there, what is skipped. */
export const Preview: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Open a bundle…' }))
    const region = await canvas.findByRole('region', { name: 'Preview of the bundle' })
    await expect(region).toHaveTextContent('From a Mac with Intel')
    await expect(canvas.getByRole('note')).toHaveTextContent('different kind of Mac')
    await expect(canvas.getByText('To install: 3')).toBeVisible()
    await expect(canvas.getByText('Already installed: 1')).toBeVisible()
    await expect(canvas.getByText('Skipped: 2')).toBeVisible()
    await expect(canvas.getByText('Taps to add: 1')).toBeVisible()
    await expect(canvas.getByText('Handled by Homebrew: 1')).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Install and merge' })).toBeEnabled()
    await expect(canvas.getByRole('checkbox', { name: /Pin again: 1/ })).toBeChecked()
    await expectNoA11yViolations(canvasElement)
  },
}

/** Opening the lists shows each package and why a skipped one is left out. */
export const SkippedReasons: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Open a bundle…' }))
    await userEvent.click(await canvas.findByText('Skipped: 2'))
    await expect(await canvas.findByText('parallels-intel')).toBeVisible()
    await expect(canvas.getByText('Intel only')).toBeVisible()
    await expect(canvas.getByText('Not in Homebrew')).toBeVisible()
  },
}

/** Long names wrap instead of pushing the page wide. */
export const LongNames: Story = {
  parameters: {
    backend: {
      'app.App.PreviewMoveBundle': () => ({
        ...storyMovePlan,
        install: [
          {
            name: 'a-very-long-organisation-name/homebrew-tools/a-formula-with-an-extremely-long-name-indeed',
            cask: false,
            tap: 'a-very-long-organisation-name/homebrew-tools',
          },
        ],
      }),
    },
  },
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Open a bundle…' }))
    await userEvent.click(await canvas.findByText('To install: 1'))
    await expect(await canvas.findByText(/a-formula-with-an-extremely-long-name-indeed/)).toBeVisible()
    await waitFor(() => expect(canvasElement.scrollWidth).toBeLessThanOrEqual(canvasElement.clientWidth))
  },
}

/** Everything in the bundle is already here and there is no data: nothing to approve. */
export const NothingToDo: Story = {
  parameters: {
    backend: {
      'app.App.PreviewMoveBundle': () => ({
        ...storyMovePlan,
        manifest: { ...storyMovePlan.manifest, hasData: false, arch: 'arm64' },
        differentCpu: false,
        install: [],
        skipped: [],
        tapsToAdd: [],
        other: [],
        pins: [],
        services: [],
        hasData: false,
        merge: { favorites: 0, tags: 0, notes: 0, notesKept: 0, held: 0, settings: [] },
      }),
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Open a bundle…' }))
    await expect(await canvas.findByText(/Nothing to do/)).toBeVisible()
    await expect(canvas.queryByRole('button', { name: /Install|Merge/ })).toBeNull()
    await expect(canvas.getByText('This bundle holds a Brewfile only.')).toBeVisible()
  },
}

/** A damaged or newer bundle is explained, and nothing is shown to approve. */
export const CorruptBundle: Story = {
  parameters: {
    backend: { 'app.App.PreviewMoveBundle': fails("that isn't a mead bundle: it isn't a zip file") },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Open a bundle…' }))
    await expect(await canvas.findByRole('alert')).toHaveTextContent("it isn't a zip file")
    await expect(canvas.queryByRole('region', { name: 'Preview of the bundle' })).toBeNull()
  },
}

export const NewerBundle: Story = {
  parameters: {
    backend: {
      'app.App.PreviewMoveBundle': fails('this bundle was made by a newer mead: update mead, then open it again'),
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Open a bundle…' }))
    await expect(await canvas.findByRole('alert')).toHaveTextContent('newer mead')
  },
}

/** Approving merges the data, runs the install job, then pins and starts services. */
export const Approve: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Open a bundle…' }))
    await userEvent.click(await canvas.findByRole('button', { name: 'Install and merge' }))
    await expect(await canvas.findByText(/Done\./)).toBeVisible()
  },
}
