import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import JobConsole from './JobConsole'
import {
  mockJobsSignal,
  mockConsoleOpenSignal,
  mockSelectedJobIdSignal,
  type JobState,
} from '../../.storybook/mocks/JobsContext'

const runningJob: JobState = {
  id: 'install-wget',
  title: 'Install wget',
  status: 'running',
  startedAt: Date.now() - 4_000,
  quiet: false,
  interactive: false,
  lines: [
    { stream: 'stdout', text: '==> Downloading https://ghcr.io/v2/homebrew/core/wget/manifests/1.25.0' },
    { stream: 'stdout', text: '==> Pouring wget--1.25.0.arm64_sequoia.bottle.tar.gz' },
  ],
}

const finishedJob: JobState = {
  id: 'upgrade-ffmpeg',
  title: 'Upgrade ffmpeg',
  status: 'success',
  startedAt: Date.now() - 60_000,
  endedAt: Date.now() - 55_000,
  quiet: false,
  interactive: false,
  lines: [{ stream: 'stdout', text: '🍺  ffmpeg 8.0 is already installed' }],
}

const failedJob: JobState = {
  id: 'uninstall-broken',
  title: 'Uninstall broken-formula',
  status: 'error',
  exitCode: 1,
  startedAt: Date.now() - 30_000,
  endedAt: Date.now() - 29_000,
  quiet: false,
  interactive: false,
  lines: [{ stream: 'stderr', text: 'Error: Permission denied @ unlink_internal' }],
}

// Refused because the cask's tap isn't trusted, so the console offers to
// trust it.
const untrustedTapJob: JobState = {
  ...failedJob,
  id: 'install-hashicorp-vagrant',
  title: 'Install hashicorp-vagrant',
  lines: [
    {
      stream: 'stderr',
      text: 'Error: Refusing to load cask hashicorp/tap/hashicorp-vagrant from untrusted tap hashicorp/tap.',
    },
  ],
}

// An interactive (pty-backed) job waiting on a password -- see
// App.SendJobInput/jobs.Manager.StartMas. The "Password:" line has no
// trailing newline on the real terminal, which is exactly why it's its own
// line here rather than tacked onto the previous one: splitPTYChunk (Go
// side) flushes an unterminated prompt immediately rather than waiting for
// a delimiter that would never arrive before the user responds.
const awaitingPasswordJob: JobState = {
  id: 'upgrade-xcode',
  title: 'Upgrade App Store app 497799835',
  status: 'running',
  startedAt: Date.now() - 8_000,
  quiet: false,
  interactive: true,
  lines: [
    { stream: 'stdout', text: 'Downloading Xcode (12.1 GB)' },
    { stream: 'stdout', text: 'Installing Xcode' },
    { stream: 'stdout', text: 'Password:' },
  ],
}

// Aligned columns, as brew prints them, then an error.
const columnsJob: JobState = {
  id: 'outdated-columns',
  title: 'Upgrade all',
  status: 'error',
  exitCode: 1,
  startedAt: Date.now() - 30_000,
  endedAt: Date.now() - 29_000,
  quiet: false,
  interactive: false,
  lines: [
    { stream: 'stdout', text: 'Name        Current     Latest' },
    { stream: 'stdout', text: 'wget        1.24.5      1.25.0' },
    { stream: 'stderr', text: 'Error: wget: no bottle available' },
  ],
}

// brew has printed nothing for a while and its process tree holds hdiutil.
const waitingJob = (waiting: NonNullable<JobState['waiting']>): JobState => ({
  id: 'upgrade-some-app',
  title: 'Upgrade some-app',
  status: 'running',
  startedAt: Date.now() - 40_000,
  quiet: false,
  interactive: false,
  waiting,
  lines: [
    { stream: 'stdout', text: '==> Would upgrade 1 requested outdated package' },
    { stream: 'stdout', text: '==> Fetching downloads for: some-app' },
  ],
})

const queuedJob = (name: string, position: number): JobState => ({
  id: 'install-' + name,
  title: 'Install ' + name,
  status: 'queued',
  position,
  waitingFor: 'Install wget',
  startedAt: Date.now() - 2_000,
  quiet: false,
  interactive: false,
  lines: [],
})

const flagsJob: JobState = {
  ...runningJob,
  id: 'install-ripgrep-all',
  title: 'Install ripgrep-all (--build-from-source)',
}

// Cancelled while it waited in the queue: it never ran.
const cancelledJob: JobState = {
  id: 'install-pgrep',
  title: 'Install pgrep',
  status: 'cancelled',
  error: 'Cancelled before it started.',
  startedAt: Date.now() - 10_000,
  endedAt: Date.now() - 5_000,
  quiet: false,
  interactive: false,
  lines: [],
}

// Brew said where it is: a download at 45% of the third of twelve packages.
const progressJob = (progress: NonNullable<JobState['progress']>): JobState => ({
  id: 'upgrade-all',
  title: 'Upgrade all',
  status: 'running',
  startedAt: Date.now() - 83_000,
  quiet: false,
  interactive: false,
  progress,
  lines: [
    { stream: 'stdout', text: '==> Upgrading 12 outdated packages:' },
    { stream: 'stdout', text: '==> Upgrading ripgrep' },
    { stream: 'stdout', text: '==> Downloading https://ghcr.io/v2/homebrew/core/ripgrep/blobs/sha256:abc' },
  ],
})

// A cask upgrade macOS App Management blocked (Homebrew/brew#24367).
const appManagementJob: JobState = {
  id: 'upgrade-netbird',
  title: 'Upgrade netbird-ui',
  status: 'error',
  exitCode: 1,
  startedAt: Date.now() - 30_000,
  endedAt: Date.now() - 29_000,
  quiet: false,
  interactive: false,
  retry: async () => 'new-job',
  explanation: {
    kind: 'appManagement',
    summary: '',
    cause: '',
    nextStep: '',
    action: 'openPrivacy',
    retry: true,
    params: { app: '/Applications/Netbird UI.app' },
  },
  lines: [
    { stream: 'stdout', text: "==> Moving App 'netbird_ui_darwin' to '/Applications/Netbird UI.app'" },
    {
      stream: 'stderr',
      text: 'chmod: Unable to change file mode on /Applications/Netbird UI.app/installer.sh: Operation not permitted',
    },
    { stream: 'stderr', text: 'Error: netbirdio/tap/netbird-ui: Failure while executing; `/usr/bin/env chmod`' },
  ],
}

const diskFullJob: JobState = {
  ...appManagementJob,
  id: 'install-llvm',
  title: 'Install llvm',
  explanation: {
    kind: 'diskFull',
    summary: '',
    cause: '',
    nextStep: '',
    action: 'openMaintenance',
    retry: true,
    freeBytes: 412_000_000,
  },
  lines: [{ stream: 'stderr', text: 'Error: Not enough disk space to extract:' }],
}

// The failure is explained, but the job has nothing to re-run (started from outside mead's own actions).
const explainedNoRetryJob: JobState = {
  ...appManagementJob,
  id: 'install-wgett',
  title: 'Install wgett',
  retry: undefined,
  explanation: {
    kind: 'notFound',
    summary: '',
    cause: '',
    nextStep: '',
    command: 'brew search wgett',
    params: { name: 'wgett' },
  },
  lines: [{ stream: 'stderr', text: 'Error: No formulae or casks found for wgett.' }],
}

const scenarios = {
  progressDownload: [
    progressJob({ step: 'downloading', package: 'ripgrep', index: 3, total: 12, percent: 45, speed: 3_500_000 }),
  ],
  progressIndeterminate: [progressJob({ step: 'building', package: 'somelib', percent: -1 })],
  progressUnknown: [progressJob({ percent: -1 })],
  explainedAppManagement: [appManagementJob],
  explainedDiskFull: [diskFullJob],
  explainedNoRetry: [explainedNoRetryJob],
  flags: [flagsJob],
  cancelled: [runningJob, cancelledJob],
  queue: [
    runningJob,
    queuedJob('jq', 1),
    queuedJob('ripgrep', 2),
    queuedJob('a-very-long-package-name-that-keeps-going', 3),
  ],
  queueNext: [runningJob, queuedJob('jq', 1)],
  waitingDiskImage: [waitingJob('diskImage')],
  waitingDiskImageStuck: [waitingJob('diskImageStuck')],
  waitingPassword: [waitingJob('password')],
  columns: [columnsJob],
  empty: [],
  running: [runningJob],
  runningAndFinished: [finishedJob, runningJob],
  failed: [failedJob],
  mixed: [finishedJob, runningJob, failedJob],
  awaitingPassword: [awaitingPasswordJob],
  untrustedTap: [untrustedTapJob],
} as const

type Scenario = keyof typeof scenarios

interface StoryArgs {
  scenario: Scenario
  consoleOpen: boolean
}

// JobConsole takes no props at all -- its entire state (jobs, consoleOpen,
// selectedJobId) comes from useJobs(), which .storybook/main.ts aliases to
// the signal-backed mock in .storybook/mocks/JobsContext.tsx. So instead of
// argTypes mapping to real component props, this story's args map to
// "preset scenario" + "expanded" controls, and the render function pushes
// those into the mock signals -- the same effect as Controls driving props
// directly, just one level removed through the mocked context.
const meta: Meta<StoryArgs> = {
  title: 'Components/JobConsole',
  argTypes: {
    scenario: {
      control: 'select',
      options: Object.keys(scenarios) as Scenario[],
      description: 'Which set of fake jobs useJobs() returns',
    },
    consoleOpen: { control: 'boolean' },
  },
  args: {
    scenario: 'runningAndFinished',
    consoleOpen: true,
  },
  render: (args) => {
    const jobs = [...scenarios[args.scenario]]
    mockJobsSignal.value = jobs
    mockConsoleOpenSignal.value = args.consoleOpen
    mockSelectedJobIdSignal.value = jobs[jobs.length - 1]?.id ?? null
    return <JobConsole />
  },
}
export default meta

type Story = StoryObj<StoryArgs>

export const Default: Story = {}

export const FlagsInTitle: Story = {
  args: { scenario: 'flags' },
  play: async ({ canvas }) => {
    // "--" in a proportional font is drawn as one short dash, which is a different flag.
    await expect(await canvas.findByRole('region', { name: 'Activity' })).toBeInTheDocument()
    const flags = await canvas.findAllByText('--build-from-source')
    await expect(flags.length).toBeGreaterThan(0)
    for (const f of flags) await expect(getComputedStyle(f).fontFamily).toMatch(/mono/i)
  },
}

export const Empty: Story = {
  args: { scenario: 'empty' },
}

export const Failed: Story = {
  args: { scenario: 'failed' },
}

/** A failed job offers Copy diagnostics, which opens the preview of the text for a Homebrew bug report. */
export const FailedJobOffersDiagnostics: Story = {
  args: { scenario: 'failed' },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Copy diagnostics' }))
    await expect(await canvas.findByTestId('diagnostics-text')).toHaveTextContent('Nothing was sent anywhere')
    await userEvent.click(within(canvas.getByRole('dialog')).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(canvas.queryByTestId('diagnostics-text')).toBeNull())
  },
}

export const Collapsed: Story = {
  args: { scenario: 'running', consoleOpen: false },
}

export const AwaitingPassword: Story = {
  args: { scenario: 'awaitingPassword' },
}

/** A quiet job says why, in words, with a label for screen readers. */
export const WaitingOnDiskImage: Story = {
  args: { scenario: 'waitingDiskImage' },
  play: async ({ canvas }) => {
    const note = await canvas.findByRole('status')
    await expect(note).toHaveTextContent('macOS is opening the disk image')
    await expect(note).toHaveTextContent('check for a dialog')
    await expect(note).toHaveTextContent('Why this is taking a while')
    await expect(canvas.getByRole('button', { name: 'Cancel' })).toBeVisible()
  },
}

export const WaitingOnDiskImageStuck: Story = {
  args: { scenario: 'waitingDiskImageStuck' },
  play: async ({ canvas }) => {
    const note = await canvas.findByRole('status')
    await expect(note).toHaveTextContent('The download is fine')
    await expect(note).toHaveTextContent('restart your Mac')
    await expect(note).not.toHaveTextContent('Time Machine')
  },
}

export const WaitingOnPassword: Story = {
  args: { scenario: 'waitingPassword' },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('status')).toHaveTextContent('asking for your password')
  },
}

/** The note is plain text on the console's own surface, at 4.5:1 or better. */
export const WaitingNoteIsReadable: Story = {
  args: { scenario: 'waitingDiskImage' },
  play: async ({ canvas }) => {
    const note = await canvas.findByRole('status')
    const bg = getComputedStyle(note).backgroundColor
    const parentBg = getComputedStyle(note.parentElement!).backgroundColor
    // the note's own fill is translucent, so compare against the opaque surface behind it
    await expect(ratio(getComputedStyle(note).color, bg.includes('rgba') ? parentBg : bg)).toBeGreaterThanOrEqual(4.5)
  },
}

export const UntrustedTap: Story = {
  args: { scenario: 'untrustedTap' },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('button', { name: 'Trust all of hashicorp/tap' })).toBeVisible()
  },
}

/** The refusal names the one cask, so the console offers to trust only that, as well as its tap. */
export const UntrustedTapOffersTheItem: Story = {
  args: { scenario: 'untrustedTap' },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByText(
        "Homebrew won't load the cask hashicorp/tap/hashicorp-vagrant because its tap hashicorp/tap isn't trusted."
      )
    ).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Trust hashicorp/tap/hashicorp-vagrant' })).toBeVisible()
  },
}

/** Brew's spacing survives and errors stand out. */
export const ColumnsAndErrors: Story = {
  args: { scenario: 'columns' },
  play: async ({ canvas }) => {
    const line = await canvas.findByText(/wget\s+1\.24\.5/)
    await expect(getComputedStyle(line).whiteSpace).toBe('pre-wrap')
    const err = canvas.getByText('Error: wget: no bottle available')
    await expect(getComputedStyle(err).fontWeight).not.toBe(getComputedStyle(line).fontWeight)
    await expect(canvas.getByRole('button', { name: 'Close' })).toBeVisible()
  },
}

// Relative luminance contrast of a computed colour pair (opaque colours only).
function rgb(css: string): [number, number, number] {
  const c = document.createElement('canvas').getContext('2d')!
  c.fillStyle = css
  c.fillRect(0, 0, 1, 1)
  const d = c.getImageData(0, 0, 1, 1).data
  return [d[0], d[1], d[2]]
}
function ratio(a: string, b: string) {
  const lum = (v: [number, number, number]) => {
    const [r, g, bl] = v.map((x) => {
      const s = x / 255
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const [l1, l2] = [lum(rgb(a)), lum(rgb(b))]
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

/** The output is a log, and failure text on the pane reads at 4.5:1 or better. */
export const FailedOutputIsReadable: Story = {
  args: { scenario: 'failed' },
  play: async ({ canvas }) => {
    const log = await canvas.findByRole('log', { name: 'Job output' })
    const err = canvas.getByText('Error: Permission denied @ unlink_internal')
    const bg = getComputedStyle(log).backgroundColor
    await expect(ratio(getComputedStyle(err).color, bg)).toBeGreaterThanOrEqual(4.5)
    await expect(canvas.getAllByRole('img', { name: 'Failed' }).length).toBeGreaterThan(0)
  },
}

/** Each job state has a text label as well as a colour. */
export const StatusLabels: Story = {
  args: { scenario: 'mixed' },
  play: async ({ canvas }) => {
    await expect((await canvas.findAllByRole('img', { name: 'Succeeded' })).length).toBeGreaterThan(0)
    await expect(canvas.getAllByRole('img', { name: 'Failed' }).length).toBeGreaterThan(0)
    await expect(canvas.getAllByRole('img', { name: 'Running…' }).length).toBeGreaterThan(0)
  },
}

/** Collapsed height is rem based, so it follows the text size. */
export const CollapsedUsesRem: Story = {
  args: { scenario: 'running', consoleOpen: false },
  play: async ({ canvasElement }) => {
    const root = canvasElement.querySelector<HTMLElement>('[style*="height"]')!
    await expect(root.style.height).toBe('2.5rem')
  },
}

/**
 * The browser API can't emulate prefers-reduced-motion from a story (the real-app Playwright run does that),
 * so this checks the stylesheet carries the rule that turns transitions off and slows spinners.
 */
export const ReducedMotionRule: Story = {
  args: { scenario: 'running' },
  play: async () => {
    const rules: string[] = []
    const walk = (list: CSSRuleList) => {
      for (const r of Array.from(list)) {
        if (r instanceof CSSMediaRule && r.conditionText.includes('prefers-reduced-motion: reduce')) {
          rules.push(
            Array.from(r.cssRules)
              .map((x) => x.cssText)
              .join('\n')
          )
        } else if ('cssRules' in r) walk((r as CSSGroupingRule).cssRules)
      }
    }
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        walk(sheet.cssRules)
      } catch {
        // cross-origin sheet
      }
    }
    const css = rules.join('\n')
    await expect(css).toContain('transition-duration')
    await expect(css).toContain('animation-duration')
    await expect(css).toContain('.loading')
  },
}

/** Status icons on the selected (active) row reach 3:1 against the active background. */
export const ActiveRowStatusIcons: Story = {
  args: { scenario: 'mixed' },
  play: async ({ canvasElement }) => {
    const rows = await within(canvasElement).findAllByRole('listitem')
    await expect(rows.length).toBe(3)
    // Select each job in turn: failed (already selected), finished, running.
    for (const [i, row] of rows.entries()) {
      const btn = row.querySelector('button')!
      if (i > 0) await userEvent.click(btn)
      await expect(btn.classList.contains('menu-active')).toBe(true)
      const icon = btn.querySelector('.status-icon') as HTMLElement
      // The row's background fades in; wait for it to settle.
      await waitFor(() =>
        expect(ratio(getComputedStyle(icon).color, getComputedStyle(btn).backgroundColor)).toBeGreaterThanOrEqual(3)
      )
    }
  },
}

/** Three installs queued behind a running one: the console says what each waits for. */
export const Queued: Story = {
  args: { scenario: 'queue' },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('3 waiting')).toBeVisible()
    await expect(canvas.getByText('1 running')).toBeVisible()
    await expect(canvas.getByText('Waiting for Install wget')).toBeVisible()
    await expect(canvas.getByText('3 jobs ahead')).toBeVisible()
    await expect(canvas.getByText(/This job starts when the one ahead of it finishes/)).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Run next' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Cancel' })).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: /Install jq/ }))
    await expect(await canvas.findByText('Next in line')).toBeVisible()
    await expect(canvas.queryByRole('button', { name: 'Run next' })).toBeNull()
    await expect(canvas.getByRole('button', { name: 'Cancel' })).toBeVisible()
  },
}

export const QueuedNext: Story = {
  args: { scenario: 'queueNext' },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Next in line')).toBeVisible()
    await expect(canvas.queryByRole('button', { name: 'Run next' })).toBeNull()
  },
}

/** A job cancelled while it waited is quiet: its own label, no exit code, no gist button, no "Waiting for output". */
export const CancelledBeforeItStarted: Story = {
  args: { scenario: 'cancelled' },
  play: async ({ canvas }) => {
    await expect((await canvas.findAllByRole('img', { name: 'Cancelled' })).length).toBeGreaterThan(0)
    await expect(canvas.getAllByText('Cancelled').length).toBeGreaterThan(0)
    await expect(canvas.getByText('Cancelled before it started.')).toBeVisible()
    await expect(canvas.queryByText(/Failed \(exit/)).toBeNull()
    await expect(canvas.queryByText('Waiting for output...')).toBeNull()
    await expect(canvas.queryByRole('button', { name: /gist/i })).toBeNull()
    await expect(canvas.queryByRole('img', { name: 'Failed' })).toBeNull()
  },
}

/** Brew printed a percentage, so the strip shows the step, package, count, percent, speed and time. */
export const ProgressWithPercent: Story = {
  args: { scenario: 'progressDownload' },
  play: async ({ canvas }) => {
    const strip = await canvas.findByRole('group', { name: 'Job progress' })
    await expect(strip).toHaveTextContent('Downloading')
    await expect(strip).toHaveTextContent('3 of 12')
    await expect(strip).toHaveTextContent('45%')
    await expect(canvas.getAllByRole('progressbar')[0]).toHaveValue(45)
  },
}

export const ProgressIndeterminate: Story = {
  args: { scenario: 'progressIndeterminate' },
  play: async ({ canvas }) => {
    const strip = await canvas.findByRole('group', { name: 'Job progress' })
    await expect(strip).toHaveTextContent('Building from source')
    await expect(within(strip).getByRole('progressbar')).not.toHaveAttribute('value')
  },
}

/** Brew said nothing mead understands, so only the log shows, as before. */
export const ProgressUnknownShowsOnlyTheLog: Story = {
  args: { scenario: 'progressUnknown' },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('log', { name: 'Job output' })).toBeVisible()
    await expect(canvas.queryByRole('group', { name: 'Job progress' })).toBeNull()
  },
}

/** The collapsed bar names the step of the running job. */
export const ProgressInTheCollapsedBar: Story = {
  args: { scenario: 'progressDownload', consoleOpen: false },
  play: async ({ canvas }) => {
    await expect(await canvas.findByTestId('collapsed-step')).toHaveTextContent('Downloading')
  },
}

/** A failed job opens with What went wrong above the output, and its button works from the keyboard. */
export const ExplainedFailure: Story = {
  args: { scenario: 'explainedAppManagement' },
  play: async ({ canvas }) => {
    const card = await canvas.findByRole('region', { name: 'What went wrong' })
    await expect(card).toHaveTextContent('macOS stopped Homebrew from changing an app in /Applications.')
    await expect(canvas.getByRole('link', { name: 'Open Privacy & Security' })).toBeVisible()
    // The output is still there below it, with room to read (the console grows for the card).
    const log = await canvas.findByRole('log', { name: 'Job output' })
    await expect(log).toHaveTextContent('Operation not permitted')
    await expect(log.getBoundingClientRect().height).toBeGreaterThanOrEqual(80)
    // Both buttons sit in the card's first row, so they are never cut off.
    const cardBox = card.getBoundingClientRect()
    const retryBox = canvas.getByRole('button', { name: 'Try again' }).getBoundingClientRect()
    await expect(retryBox.bottom).toBeLessThanOrEqual(cardBox.bottom)
    const retry = canvas.getByRole('button', { name: 'Try again' })
    retry.focus()
    await expect(retry).toHaveFocus()
  },
}

export const ExplainedDiskFull: Story = {
  args: { scenario: 'explainedDiskFull' },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('412 MB free on this disk')).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Open Maintenance' })).toBeVisible()
  },
}

/** Nothing to re-run, so no Try again, but the command to copy is there. */
export const ExplainedWithoutRetry: Story = {
  args: { scenario: 'explainedNoRetry' },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('brew search wgett')).toBeVisible()
    await expect(canvas.queryByRole('button', { name: 'Try again' })).toBeNull()
  },
}

/** A failure the table does not know shows just the output, with no card. */
export const UnknownFailureHasNoCard: Story = {
  args: { scenario: 'failed' },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('log', { name: 'Job output' })).toBeVisible()
    await expect(canvas.queryByRole('region', { name: 'What went wrong' })).toBeNull()
  },
}

/** A cancelled job is not a failure (#520): no card, however its output reads. */
export const CancelledHasNoCard: Story = {
  args: { scenario: 'cancelled' },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('log', { name: 'Job output' })).toBeVisible()
    await expect(canvas.queryByRole('region', { name: 'What went wrong' })).toBeNull()
  },
}
