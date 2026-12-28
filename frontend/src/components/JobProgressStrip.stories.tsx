import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, waitFor, within } from 'storybook/test'
import { expectNoA11yViolations } from '../test/axe'
import JobProgressStrip from './JobProgressStrip'
import type { JobProgress } from '../lib/jobProgress'

const started = Date.now() - 83_000

const meta: Meta<typeof JobProgressStrip> = {
  title: 'Components/JobProgressStrip',
  component: JobProgressStrip,
  args: { startedAt: started },
}
export default meta

type Story = StoryObj<typeof JobProgressStrip>

const step = (name: string, extra: Partial<JobProgress> = {}): Story => ({
  args: { progress: { step: name, percent: -1, ...extra } },
})

export const Fetching: Story = {
  ...step('fetching', { package: 'ripgrep and fd' }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByTestId('progress-text')).toHaveTextContent('Fetching downloads')
    // No percentage from brew, so the bar is indeterminate and says nothing it does not know.
    await expect(canvas.getByRole('progressbar')).not.toHaveAttribute('value')
  },
}

/** A download with a percentage and a speed from curl's meter. */
export const DownloadingWithPercent: Story = {
  ...step('downloading', { package: 'ripgrep', percent: 45, speed: 3_500_000 }),
  play: async ({ canvas }) => {
    const text = await canvas.findByTestId('progress-text')
    await expect(text).toHaveTextContent('Downloading')
    await expect(text).toHaveTextContent('ripgrep')
    await expect(text).toHaveTextContent('45%')
    await expect(text).toHaveTextContent('3.5 MB/s')
    await waitFor(() => expect(text).toHaveTextContent(/1:\d\d elapsed/))
    const bar = canvas.getByRole('progressbar')
    await expect(bar).toHaveValue(45)
  },
}

/** A download brew printed no percentage for: the bar is indeterminate. */
export const DownloadingIndeterminate: Story = {
  ...step('downloading', { package: 'firefox' }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByTestId('progress-text')).toHaveTextContent('Downloading')
    await expect(canvas.getByRole('progressbar')).not.toHaveAttribute('value')
  },
}

/** The package counter of an upgrade of several. */
export const UpgradeAll: Story = {
  ...step('pouring', { package: 'ripgrep', index: 3, total: 12 }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByTestId('progress-text')).toHaveTextContent('3 of 12')
  },
}

export const Pouring = step('pouring', { package: 'wget' })
export const Installing = step('installing', { package: 'wget' })
export const Upgrading = step('upgrading', { package: 'wget', index: 1, total: 4 })
export const MovingAnApp = step('moving', { package: 'firefox' })
export const Linking = step('linking', { package: 'firefox' })
export const PostInstall = step('postinstall', { package: 'somelib' })
export const BuildingFromSource = step('building', { package: 'somelib' })
export const CleaningUp = step('cleaning', { package: 'wget' })
export const Uninstalling = step('uninstalling', { package: 'wget' })

/** A step this build does not know leaves nothing on screen, like a brew with no progress lines at all. */
export const UnknownStepShowsNothing: Story = {
  args: { progress: { step: 'frobnicating', percent: -1 } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('group')).toBeNull()
  },
}

export const NoProgressShowsNothing: Story = {
  args: { progress: undefined },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('group')).toBeNull()
  },
}

/** A very long package name is cut with an ellipsis and the bar stays on the line. */
export const LongPackageName: Story = {
  ...step('downloading', { package: 'a-very-long-package-name-that-keeps-going-and-going-and-going', percent: 80 }),
  decorators: [
    (Story) => (
      <div style={{ width: '28rem' }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas }) => {
    const group = await canvas.findByRole('group', { name: 'Job progress' })
    await expect(group.scrollWidth).toBeLessThanOrEqual(group.clientWidth + 1)
    await expect(canvas.getByRole('progressbar')).toBeVisible()
  },
}

function Themed({ theme }: { theme: 'light' | 'dark' }) {
  return (
    <div data-theme={theme} className="bg-base-200 text-base-content w-[40rem]">
      <JobProgressStrip
        startedAt={started}
        progress={{ step: 'downloading', package: 'ripgrep', index: 3, total: 12, percent: 45, speed: 3_500_000 }}
      />
    </div>
  )
}

export const Light: Story = {
  render: () => <Themed theme="light" />,
  play: async ({ canvasElement }) => {
    await expectNoA11yViolations(await within(canvasElement).findByRole('group'))
  },
}

export const Dark: Story = {
  render: () => <Themed theme="dark" />,
  play: async ({ canvasElement }) => {
    await expectNoA11yViolations(await within(canvasElement).findByRole('group'))
  },
}

/**
 * The browser API can't emulate prefers-reduced-motion from a story (the real-app Playwright run does that),
 * so this checks the stylesheet carries the rule that stops the indeterminate bar moving.
 */
export const ReducedMotionRule: Story = {
  ...step('building', { package: 'somelib' }),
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
    await expect(rules.join('\n')).toContain('.progress:indeterminate')
  },
}
