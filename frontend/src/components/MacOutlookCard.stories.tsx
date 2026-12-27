import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, waitFor } from 'storybook/test'
import MacOutlookCard from './MacOutlookCard'
import { fails } from '../../.storybook/mocks/wailsApi'

const meta: Meta<typeof MacOutlookCard> = {
  title: 'Components/MacOutlookCard',
  component: MacOutlookCard,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof MacOutlookCard>

const intelSonoma = {
  arch: 'x86_64',
  macos: '14.7.1',
  macosName: 'Sonoma',
  bottleTag: 'sonoma',
  status: 'intel',
  relevant: true,
  events: [{ kind: 'intelStops', date: '2027-09-01' }],
  checked: 212,
  builtFromSource: [{ name: 'terraform', version: '1.5.7' }],
  noBottle: [
    { name: 'terraform', version: '1.5.7' },
    { name: 'calculix-ccx', version: '2.22' },
  ],
  atRisk: [
    { name: 'wget', version: '1.25' },
    { name: 'jq', version: '1.8.1' },
    { name: 'a-package-with-a-very-long-name-that-has-to-wrap-inside-the-card-without-breaking', version: '1' },
  ],
}

/** An Intel Mac: Homebrew stops running on it on 1 September 2027. */
export const IntelMac: Story = {
  parameters: { backend: { 'app.App.MacOutlook': () => intelSonoma } },
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByRole('heading', { name: "Your Mac's outlook" })).toBeVisible()
    await expect(canvas.getByText('Intel Mac running macOS 14.7.1')).toBeVisible()
    await expect(canvas.getByText('September 1, 2027')).toBeVisible()
    await expect(canvas.getByText(/Homebrew stops running on Intel Macs/)).toBeVisible()
    await userEvent.click(canvas.getByText('No bottle for this Mac'))
    await expect(await canvas.findByText('calculix-ccx')).toBeVisible()
    await userEvent.click(canvas.getByText('Bottle today, may lose it'))
    await expect(await canvas.findByText('wget')).toBeVisible()
    await expect(canvas.getByRole('link', { name: 'Homebrew 7.0.0 announcement' })).toBeVisible()
    await expect(canvas.getByText(/Checked December 2026/)).toBeVisible()
  },
}

/** Apple Silicon on an older macOS, which Homebrew no longer tests. */
export const AppleSiliconVentura: Story = {
  parameters: {
    backend: {
      'app.App.MacOutlook': () => ({
        ...intelSonoma,
        arch: 'arm64',
        macos: '13.6',
        macosName: 'Ventura',
        bottleTag: 'arm64_ventura',
        status: 'tier3',
        events: [{ kind: 'tierShift', date: '2027-09' }],
      }),
    },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Apple Silicon Mac running macOS 13.6')).toBeVisible()
    await expect(canvas.getByText(/no longer tests macOS 13.6/)).toBeVisible()
    await expect(canvas.getByText('September 2027')).toBeVisible()
  },
}

/** Sequoia is fully supported today, with a change expected next year. */
export const AppleSiliconSequoia: Story = {
  parameters: {
    backend: {
      'app.App.MacOutlook': () => ({
        ...intelSonoma,
        arch: 'arm64',
        macos: '15.2',
        macosName: 'Sequoia',
        bottleTag: 'arm64_sequoia',
        status: 'approaching',
        events: [{ kind: 'tierShift', date: '2027-09' }],
        atRisk: [],
      }),
    },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/fully supported today/)).toBeVisible()
    await expect(canvas.queryByText('Bottle today, may lose it')).toBeNull()
  },
}

/** Nothing to warn about: every formula has a bottle. */
export const AllBottled: Story = {
  parameters: {
    backend: {
      'app.App.MacOutlook': () => ({ ...intelSonoma, builtFromSource: [], noBottle: [], atRisk: [] }),
    },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/Every installed formula has a bottle/)).toBeVisible()
  },
}

/** Apple Silicon on a current macOS: the card isn't shown. */
export const NotNeeded: Story = {
  play: async ({ canvas }) => {
    // Give the (default, not relevant) answer time to arrive, then check there is no card.
    await new Promise((r) => setTimeout(r, 300))
    await waitFor(() => expect(canvas.queryByRole('heading', { name: "Your Mac's outlook" })).toBeNull())
  },
}

/** If the check fails the card stays out of the way. */
export const CheckFails: Story = {
  parameters: { backend: { 'app.App.MacOutlook': fails('brew is busy') } },
  play: async ({ canvas }) => {
    await new Promise((r) => setTimeout(r, 300))
    await expect(canvas.queryByRole('heading', { name: "Your Mac's outlook" })).toBeNull()
  },
}
