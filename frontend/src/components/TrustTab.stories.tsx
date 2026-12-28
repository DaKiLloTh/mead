import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import TrustTab from './TrustTab'
import { fails, fakeTaps, fakeTrust } from '../../.storybook/mocks/wailsApi'
import { expectNoA11yViolations } from '../test/axe'
import { expectTablesReadable } from '../test/tableWidth'

const meta: Meta<typeof TrustTab> = {
  title: 'Components/TrustTab',
  component: TrustTab,
  parameters: { backend: {} },
  decorators: [
    (Story) => (
      <div className="p-6 max-w-5xl">
        <Story />
      </div>
    ),
  ],
}
export default meta

type Story = StoryObj<typeof TrustTab>

const allTrusted = () => fakeTaps.map((tap) => ({ ...tap, trust: tap.trust === 'untrusted' ? 'trusted' : tap.trust }))

/** Everything trusted, one row each, with what it lets Homebrew load; the default taps include one that is waiting. */
export const Default: Story = {
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByText('hashicorp/tap/terraform')).toBeVisible()
    await expect(canvas.getByText('acme/tools/deploy')).toBeVisible()
    await expect(canvas.getAllByRole('row')).toHaveLength(5) // header and four entries
    await expect(await canvas.findByRole('heading', { name: 'Waiting for your decision' })).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

export const NothingWaiting: Story = {
  parameters: { backend: { 'app.App.Taps': allTrusted } },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole('heading', { name: 'Nothing is waiting for your trust' })).toBeVisible()
    await expect(canvas.queryByRole('heading', { name: 'Waiting for your decision' })).toBeNull()
    await expectNoA11yViolations(canvasElement)
  },
}

/** Only mead's own dates show; entries set in a terminal say they were not recorded. */
export const Dates: Story = {
  play: async ({ canvas }) => {
    const row = (await canvas.findByText('acme/tools/deploy-console')).closest('tr')!
    await expect(row).toHaveTextContent('Dec 20, 2026')
    await expect(canvas.getByText('hashicorp/tap/terraform').closest('tr')).toHaveTextContent('Not recorded')
  },
}

/** Stopping to trust an entry asks (the mock confirms), runs brew untrust and drops the row. */
function trustFromWhichOneIsRemoved() {
  const removed: string[] = []
  return {
    'app.App.ListTrust': () => ({ ...fakeTrust, entries: fakeTrust.entries.filter((e) => !removed.includes(e.name)) }),
    'app.App.TrustRemove': (_kind: string, name: string) => {
      removed.push(name)
      return 'job'
    },
  }
}

export const StopTrustingOne: Story = {
  parameters: { backend: trustFromWhichOneIsRemoved() },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Stop trusting hashicorp/tap/terraform' }))
    await expect(await canvas.findByText('acme/tools/deploy')).toBeVisible()
    await expect(canvas.queryByText('hashicorp/tap/terraform')).toBeNull()
    await expect(canvas.getAllByRole('row')).toHaveLength(4)
  },
}

/** Each button names its row, and the keyboard reaches it. */
export const KeyboardUse: Story = {
  parameters: { backend: trustFromWhichOneIsRemoved() },
  play: async ({ canvas, userEvent }) => {
    const button = await canvas.findByRole('button', { name: 'Stop trusting acme/tools/deploy' })
    button.focus()
    await expect(button).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await expect(canvas.queryByText('acme/tools/deploy')).toBeNull()
  },
}

export const TrustAWaitingTap: Story = {
  parameters: {
    backend: (() => {
      let trusted = false
      return {
        'app.App.Taps': () =>
          fakeTaps.map((tap) => ({ ...tap, trust: trusted && tap.trust === 'untrusted' ? 'trusted' : tap.trust })),
        'app.App.TapTrust': () => {
          trusted = true
          return 'job'
        },
      }
    })(),
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Trust hashicorp/tap' }))
    await expect(await canvas.findByRole('heading', { name: 'Nothing is waiting for your trust' })).toBeVisible()
  },
}

const long =
  'a-very-long-organisation-name/homebrew-internal-developer-tooling/extremely-long-formula-name-with-many-parts'
export const LongNames: Story = {
  parameters: {
    backend: {
      'app.App.ListTrust': () => ({
        supported: true,
        entries: [
          {
            kind: 'formula',
            name: long,
            tap: long.slice(0, long.lastIndexOf('/')),
            item: long.slice(long.lastIndexOf('/') + 1),
            byRemote: false,
          },
          {
            kind: 'tap',
            name: 'github.com/someone/homebrew-with-a-custom-web-address',
            tap: 'github.com/someone/homebrew-with-a-custom-web-address',
            item: '',
            byRemote: true,
          },
        ],
      }),
    },
  },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByText(long)).toBeVisible()
    await expect(canvas.getByText('Trusted by its web address')).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

export const Empty: Story = {
  parameters: {
    backend: { 'app.App.ListTrust': () => ({ supported: true, entries: [] }), 'app.App.Taps': allTrusted },
  },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByText(/haven't trusted anything yet/)).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

export const OldHomebrew: Story = {
  parameters: { backend: { 'app.App.ListTrust': () => ({ supported: false, entries: [] }) } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/no trust list/)).toBeVisible()
  },
}

export const LoadError: Story = {
  parameters: { backend: { 'app.App.ListTrust': fails('trust.json is insecure') } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/trust.json is insecure/)).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Try again' })).toBeVisible()
  },
}

/** The width the Meadow panel leaves: the allowed text moves under the name and the table stays readable. */
export const PanelOpen: Story = {
  decorators: [
    (Story) => (
      <div style={{ width: 440 }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas, canvasElement }) => {
    await canvas.findByText('hashicorp/tap/terraform')
    await expect(canvas.getAllByText(/Only the formula terraform/).length).toBeGreaterThan(0)
    await expectTablesReadable(canvasElement)
    await expectNoA11yViolations(canvasElement)
  },
}
