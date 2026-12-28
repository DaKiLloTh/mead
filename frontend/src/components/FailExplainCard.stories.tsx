import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { expectNoA11yViolations } from '../test/axe'
import { viewRequestSignal } from '../context/NavigationSignal'
import FailExplainCard from './FailExplainCard'
import { privacyUrl, type FailExplanation, type FailKind } from '../lib/failExplain'

const meta: Meta<typeof FailExplainCard> = {
  title: 'Components/FailExplainCard',
  component: FailExplainCard,
  args: { onRetry: fn() },
}
export default meta

type Story = StoryObj<typeof FailExplainCard>

// What the Go table (internal/failexplain) returns for the real brew output in its testdata. The English
// sentences in it are for Meadow; the card shows the translation of each kind.
const sample = (kind: FailKind, rest: Partial<FailExplanation> = {}): FailExplanation => ({
  kind,
  summary: '',
  cause: '',
  nextStep: '',
  ...rest,
})

const samples: Record<FailKind, { x: FailExplanation; summary: string }> = {
  appManagement: {
    x: sample('appManagement', {
      action: 'openPrivacy',
      retry: true,
      params: { app: '/Applications/Netbird UI.app' },
    }),
    summary: 'macOS stopped Homebrew from changing an app in /Applications.',
  },
  groupLookup: {
    x: sample('groupLookup', { command: 'brew update' }),
    summary: 'Homebrew could not look up your Mac account’s group.',
  },
  externalPrefix: {
    x: sample('externalPrefix', { command: 'brew --prefix' }),
    summary: 'Homebrew cannot read its own files inside the macOS sandbox.',
  },
  sandbox: {
    x: sample('sandbox', { command: 'brew update' }),
    summary: 'The build sandbox stopped Homebrew from finishing this.',
  },
  diskFull: {
    x: sample('diskFull', { action: 'openMaintenance', retry: true, freeBytes: 412_000_000 }),
    summary: 'The disk is full.',
  },
  rateLimit: {
    x: sample('rateLimit', { action: 'openGitHubToken', retry: true, params: { wait: '43 minutes 12 seconds' } }),
    summary: 'GitHub says Homebrew has asked for too much too quickly.',
  },
  checksum: {
    x: sample('checksum', {
      retry: true,
      command: "rm '/Users/me/Library/Caches/Homebrew/downloads/abc--foo-1.0.tar.gz'",
    }),
    summary: 'The downloaded file is not the one Homebrew expected.',
  },
  locked: {
    x: sample('locked', { retry: true, command: "ps aux | grep '[b]rew'" }),
    summary: 'Another Homebrew command is already running.',
  },
  conflict: {
    x: sample('conflict', { command: 'brew unlink tar' }),
    summary: 'This package conflicts with one that is already installed.',
  },
  appExists: {
    x: sample('appExists', {
      command: 'brew install --cask --force visual-studio-code',
      params: { app: '/Applications/Visual Studio Code.app', name: 'visual-studio-code' },
    }),
    summary: 'An app with the same name is already in /Applications.',
  },
  alreadyInstalled: {
    x: sample('alreadyInstalled', { command: 'brew reinstall ripgrep', params: { name: 'ripgrep' } }),
    summary: 'ripgrep is already installed.',
  },
  notFound: {
    x: sample('notFound', { command: 'brew search wgett', params: { name: 'wgett' } }),
    summary: 'Homebrew has nothing called wgett.',
  },
  untrustedTap: {
    x: sample('untrustedTap', { action: 'openTrust', params: { tap: 'hashicorp/tap' } }),
    summary: 'Homebrew would not load this package because its tap, hashicorp/tap, is not trusted.',
  },
  offline: {
    x: sample('offline', { retry: true, command: 'curl -I https://formulae.brew.sh' }),
    summary: 'Homebrew could not reach the server.',
  },
  buildTools: {
    x: sample('buildTools', { retry: true, command: 'xcode-select --install' }),
    summary: 'This package has to be built from source, and the Mac has no build tools.',
  },
}

function kindStory(kind: FailKind): Story {
  const { x, summary } = samples[kind]
  return {
    args: { explanation: x },
    play: async ({ canvas }) => {
      const card = await canvas.findByRole('region', { name: 'What went wrong' })
      await expect(card).toBeVisible()
      await expect(card).toHaveTextContent(summary)
      await expect(card).toHaveTextContent('Likely cause')
      await expect(card).toHaveTextContent('Next step')
      if (x.command) await expect(canvas.getByText(x.command)).toBeVisible()
      await expectNoA11yViolations(card)
    },
  }
}

export const AppManagement: Story = {
  ...kindStory('appManagement'),
  play: async ({ canvas, args }) => {
    await expect(await canvas.findByText('macOS stopped Homebrew from changing an app in /Applications.')).toBeVisible()
    await expect(canvas.getByText('App: /Applications/Netbird UI.app')).toBeVisible()
    // The settings link opens System Settings, and Retry asks first (JobConsole). Both are keyboard reachable.
    const link = canvas.getByRole('link', { name: 'Open Privacy & Security' })
    await expect(link).toHaveAttribute('href', privacyUrl)
    const retry = canvas.getByRole('button', { name: 'Try again' })
    retry.focus()
    await userEvent.keyboard('{Enter}')
    await expect(args.onRetry).toHaveBeenCalledOnce()
  },
}
export const GroupLookup = kindStory('groupLookup')
export const ExternalPrefix = kindStory('externalPrefix')
export const Sandbox = kindStory('sandbox')
export const DiskFull: Story = {
  ...kindStory('diskFull'),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('412 MB free on this disk')).toBeVisible()
    viewRequestSignal.value = null
    await userEvent.click(canvas.getByRole('button', { name: 'Open Maintenance' }))
    await expect((viewRequestSignal.value as { view: string } | null)?.view).toBe('maintenance')
  },
}
export const RateLimit: Story = {
  ...kindStory('rateLimit'),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Homebrew says to try again in 43 minutes 12 seconds.')).toBeVisible()
    viewRequestSignal.value = null
    await userEvent.click(canvas.getByRole('button', { name: 'Add a token in Settings' }))
    await expect((viewRequestSignal.value as { view: string } | null)?.view).toBe('settings')
  },
}
export const Checksum = kindStory('checksum')
export const Locked = kindStory('locked')
export const Conflict = kindStory('conflict')
export const AppExists = kindStory('appExists')
export const AlreadyInstalled = kindStory('alreadyInstalled')
export const NotFound = kindStory('notFound')
export const UntrustedTap: Story = {
  ...kindStory('untrustedTap'),
  play: async ({ canvas }) => {
    viewRequestSignal.value = null
    const open = await canvas.findByRole('button', { name: 'Open Security' })
    open.focus()
    await userEvent.keyboard('{Enter}')
    await expect((viewRequestSignal.value as { view: string } | null)?.view).toBe('security')
  },
}
export const Offline = kindStory('offline')
export const BuildTools = kindStory('buildTools')

/** A job whose output the table does not recognise gets no card at all (JobConsole), so Retry only shows with a reason to. */
export const NoRetryWithoutAHandler: Story = {
  args: { explanation: samples.offline.x, onRetry: undefined },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('region', { name: 'What went wrong' })).toBeVisible()
    await expect(canvas.queryByRole('button', { name: 'Try again' })).toBeNull()
  },
}

/** A long app path and a long command wrap instead of pushing the card wider than the console. */
export const LongText: Story = {
  args: {
    explanation: sample('appManagement', {
      action: 'openPrivacy',
      retry: true,
      params: {
        app: '/Applications/An Extremely Long Application Name That Keeps Going And Going Beyond The Edge.app',
      },
    }),
  },
  decorators: [
    (Story) => (
      <div style={{ width: '24rem' }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement, canvas }) => {
    const card = await canvas.findByRole('region', { name: 'What went wrong' })
    await expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth + 1)
    await expect(canvasElement.scrollWidth).toBeLessThanOrEqual(canvasElement.clientWidth + 1)
  },
}

function Themed({ theme, kind }: { theme: 'light' | 'dark'; kind: FailKind }) {
  return (
    <div data-theme={theme} className="bg-base-200 text-base-content p-4 w-[34rem]">
      <FailExplainCard explanation={samples[kind].x} onRetry={() => {}} />
    </div>
  )
}

export const Light: Story = {
  render: () => <Themed theme="light" kind="appManagement" />,
  play: async ({ canvasElement }) => {
    const card = await within(canvasElement).findByRole('region', { name: 'What went wrong' })
    await expectNoA11yViolations(card)
  },
}

export const Dark: Story = {
  render: () => <Themed theme="dark" kind="checksum" />,
  play: async ({ canvasElement }) => {
    const card = await within(canvasElement).findByRole('region', { name: 'What went wrong' })
    await expectNoA11yViolations(card)
  },
}
