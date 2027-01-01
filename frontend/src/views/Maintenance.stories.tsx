import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, within } from 'storybook/test'
import Maintenance from './Maintenance'
import { setupErrorSignal, setupReportSignal } from '../context/SetupSignal'
import { setupTroubled } from '../test/setupFixtures'
import { armReady, fakeManagers } from '../test/armMoveFixtures'
import { expectTablesReadable } from '../test/tableWidth'
import { expectNoA11yViolations } from '../test/axe'

const meta: Meta<typeof Maintenance> = {
  title: 'Views/Maintenance',
  component: Maintenance,
  beforeEach: () => {
    setupReportSignal.value = null
    setupErrorSignal.value = null
  },
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof Maintenance>

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Maintenance')).toBeVisible()
  },
}

/** Next to Run Doctor: Copy diagnostics previews the text for a Homebrew bug report before anything is copied. */
export const DoctorOffersDiagnostics: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Copy diagnostics' }))
    await expect(await canvas.findByTestId('diagnostics-text')).toHaveTextContent('Made by mead on this Mac')
    await expect(canvas.getByRole('link', { name: 'Open a Homebrew issue in your browser' })).toBeInTheDocument()
  },
}

export const Repair: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('tab', { name: 'Repair' }))
    await expect(await canvas.findByRole('button', { name: 'Repair taps' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Reset' })).toBeVisible()
    await expect(await canvas.findByRole('option', { name: 'hashicorp/tap' })).toBeInTheDocument()
  },
}

/** An Intel Mac sees its outlook above the doctor. */
export const IntelOutlook: Story = {
  parameters: {
    backend: {
      'app.App.MacOutlook': () => ({
        arch: 'x86_64',
        macos: '14.7.1',
        macosName: 'Sonoma',
        bottleTag: 'sonoma',
        status: 'intel',
        relevant: true,
        events: [{ kind: 'intelStops', date: '2027-09-01' }],
        checked: 40,
        builtFromSource: [{ name: 'terraform', version: '1.5.7' }],
        noBottle: [{ name: 'terraform', version: '1.5.7' }],
        atRisk: [{ name: 'wget', version: '1.25' }],
      }),
    },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('heading', { name: "Your Mac's outlook" })).toBeVisible()
    await expect(canvas.getByRole('button', { name: /Run doctor/ })).toBeVisible()
  },
}

/** An Intel Homebrew left in /usr/local, and nodenv and pyenv with versions to link, sit with the doctor. */
export const IntelHomebrewAndVersionManagers: Story = {
  parameters: {
    backend: {
      'app.App.ArmMove': () => armReady,
      'app.App.VersionManagers': () => fakeManagers,
    },
  },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole('heading', { name: 'Move Homebrew to Apple Silicon' })).toBeVisible()
    await expect(await canvas.findByRole('heading', { name: 'Version managers' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: /Run doctor/ })).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

/** Setup checks sit below the doctor and show what needs a look on this Mac. */
export const SetupChecks: Story = {
  parameters: { backend: { 'app.App.SetupCheck': () => setupTroubled } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('region', { name: 'Setup checks' })).toBeVisible()
    await expect(await canvas.findByRole('heading', { name: 'Shell setup' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: /Run doctor/ })).toBeVisible()
  },
}

/** A package that lost a library in an upgrade. */
export const BrokenPackages: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('tab', { name: 'Repair' }))
    await userEvent.click(await canvas.findByRole('button', { name: 'Check for broken packages' }))
    await expect(await canvas.findByText('ffmpeg')).toBeVisible()
    await expect(canvas.getByText('/opt/homebrew/opt/x265/lib/libx265.215.dylib')).toBeVisible()
  },
}

/** A cask whose app was deleted by hand, one that updated itself to a new name, and one at another version. */
export const BrokenCasks: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(await canvas.findByRole('tab', { name: 'Repair' }))
    const list = await canvas.findByRole('list', { name: 'Find casks with a missing or half-updated app' })
    await expect(within(list).getByText('App not found in /Applications')).toBeVisible()
    await expect(within(list).getByText('/Applications/Firefox.app')).toBeVisible()
    await expect(within(list).getByText(/Updated itself to a new name: Alfred 6.app \(6.0.3\)/)).toBeVisible()
    await expect(within(list).getByText(/The app is version 6.1, Homebrew installed 6.0/)).toBeVisible()
    // A different version is only shown: there's nothing to remove. A renamed app can have its entry removed.
    await expect(within(list).getAllByRole('button', { name: /^Remove entry / })).toHaveLength(2)
    await expect(within(list).getAllByRole('button', { name: /^Reinstall / })).toHaveLength(3)
    await expect(within(list).getAllByRole('button', { name: /^Skip / })).toHaveLength(3)
    await expectNoA11yViolations(canvasElement)
  },
}

/** Removing the entry asks first, says what runs, and offers force as a box that starts off. */
export const RemoveACaskEntry: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('tab', { name: 'Repair' }))
    await userEvent.click(await canvas.findByRole('button', { name: 'Remove entry firefox' }))
    // Storybook's confirm agrees by itself, and the check runs again afterwards.
    await expect(await canvas.findByRole('button', { name: 'Remove entry firefox' })).toBeEnabled()
  },
}

const renamedIssue = {
  name: 'alfred',
  kind: 'renamed',
  version: '5.8.1,2349',
  missing: ['/Applications/Alfred 5.app'],
  folder: '/Applications',
  renamedTo: '/Applications/Alfred 6.app',
  onDisk: '6.0.3',
  uninstallSteps: [],
  skipped: false,
  caskMatches: false,
  canRemoveEntry: true,
}

/**
 * An app that updated itself under a new name: Reinstall, Remove entry and Skip
 * are the same kind of button, each with one line, and none is suggested. The
 * cask has caught up, and the page says so as a fact.
 */
export const RenamedCaskChoices: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(await canvas.findByRole('tab', { name: 'Repair' }))
    const list = await canvas.findByRole('list', { name: 'Find casks with a missing or half-updated app' })
    await expect(
      within(list).getByText(/Homebrew's cask is now at 6.0.3,2410, the same as the app on disk/)
    ).toBeVisible()
    const buttons = ['Reinstall alfred', 'Remove entry alfred', 'Skip alfred'].map((name) =>
      within(list).getByRole('button', { name })
    )
    // Equal buttons: none is primary, and they share one style.
    for (const b of buttons) {
      await expect(b).toBeEnabled()
      await expect(b).not.toHaveClass('btn-primary')
      await expect(b).toHaveClass('btn', 'btn-xs')
      await expect(b).not.toHaveClass('btn-ghost')
    }
    await expect(within(list).getByText('Homebrew manages the app again')).toBeVisible()
    await expect(within(list).getByText('Keep the app, Homebrew forgets it')).toBeVisible()
    await expect(within(list).getByText('Leave it')).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

/** Remove entry asks first (the mock confirm agrees), runs as a job, and the check runs again. */
export const RemoveARenamedCaskEntry: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('tab', { name: 'Repair' }))
    await userEvent.click(await canvas.findByRole('button', { name: 'Remove entry alfred' }))
    await expect(await canvas.findByRole('button', { name: 'Remove entry alfred' })).toBeEnabled()
  },
}

/** Homebrew's folder holds a real file, so Remove entry isn't offered and the page says why. */
export const RenamedCaskWithARealFile: Story = {
  parameters: {
    backend: {
      'app.App.CheckCasks': () => ({
        checked: 14,
        issues: [{ ...renamedIssue, canRemoveEntry: false, entryBlocker: '5.8.1,2349/Alfred Installer.pkg' }],
      }),
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('tab', { name: 'Repair' }))
    const list = await canvas.findByRole('list', { name: 'Find casks with a missing or half-updated app' })
    await expect(
      within(list).getByText(/holds 5.8.1,2349\/Alfred Installer.pkg, which is more than its record/)
    ).toBeVisible()
    await expect(within(list).queryByRole('button', { name: 'Remove entry alfred' })).toBeNull()
    await expect(within(list).getByRole('button', { name: 'Reinstall alfred' })).toBeVisible()
    await expect(within(list).getByRole('button', { name: 'Skip alfred' })).toBeVisible()
    // The cask is behind the app here, so nothing is said about it catching up.
    await expect(within(list).queryByText(/the same as the app on disk/)).toBeNull()
  },
}

/** Nothing is wrong. */
export const NoBrokenCasks: Story = {
  parameters: { backend: { 'app.App.CheckCasks': () => ({ checked: 14, issues: [] }) } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('tab', { name: 'Repair' }))
    await expect(await canvas.findByText('Every cask matches what is on disk.')).toBeVisible()
  },
}

/** A skipped cask is out of the list, and can be looked at again. */
export const SkippedCask: Story = {
  parameters: {
    backend: {
      'app.App.CheckCasks': () => ({
        checked: 14,
        issues: [
          {
            name: 'zoom',
            kind: 'missing-app',
            version: '6.0',
            missing: ['/Volumes/Work/Applications/zoom.us.app'],
            folder: '/Volumes/Work/Applications',
            uninstallSteps: [],
            skipped: true,
          },
        ],
      }),
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('tab', { name: 'Repair' }))
    await expect(await canvas.findByText('Skipped (1)')).toBeVisible()
    await expect(canvas.getByText('Every cask matches what is on disk.')).toBeVisible()
  },
}

/** Each brew doctor warning is a card with an explanation, and a fix only where one is safe. */
export const Doctor: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: /Run doctor/ }))
    await expect(await canvas.findByText(/aren't linked into Homebrew's folders/)).toBeVisible()
    await expect(canvas.getByText(/bin folder isn't in your PATH/)).toBeVisible()
    await expect(canvas.getByText(/has no plain explanation/)).toBeVisible()
    // The banner carries the count, once.
    await expect(canvas.getByRole('heading', { name: /Homebrew found 3 problems/ })).toBeVisible()
    // Only the unlinked keg has a fix.
    await expect(canvas.getAllByRole('button', { name: 'Fix' })).toHaveLength(1)
  },
}

/** Fixing runs the command and checks again (the mock confirm always agrees). */
export const DoctorFix: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: /Run doctor/ }))
    await userEvent.click(await canvas.findByRole('button', { name: 'Fix' }))
    await expect(await canvas.findByRole('button', { name: 'Fix' })).toBeEnabled()
  },
}

/** The Brewfile tab opens with the Brewfile mead keeps. */
export const Brewfile: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('tab', { name: 'Brewfile' }))
    await expect(await canvas.findByText('/Users/me/.Brewfile')).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Compare' })).toBeVisible()
  },
}

/** The Config output scrolls, so the keyboard can reach it and a screen reader hears what it is. */
export const ConfigBoxIsAFocusableRegion: Story = {
  parameters: { backend: { 'app.App.Config': () => `HOMEBREW_PREFIX: /opt/homebrew\n${'x'.repeat(400)}` } },
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(await canvas.findByRole('tab', { name: 'Config' }))
    const box = await canvas.findByRole('region', { name: 'Homebrew configuration' })
    await expect(box).toHaveAttribute('tabindex', '0')
    await expect(box.scrollWidth).toBeGreaterThan(box.clientWidth)
    box.focus()
    await expect(box).toHaveFocus()
    await expectNoA11yViolations(canvasElement)
  },
}

/** Dated snapshots of what is installed, with compare and restore, from their own tab. */
export const SnapshotsTab: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(await canvas.findByRole('tab', { name: 'Snapshots' }))
    await expect(await canvas.findByRole('button', { name: 'Take snapshot' })).toBeVisible()
    await expect(await canvas.findByText('First snapshot')).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

/** Export and import a bundle for a new Mac, from its own tab. */
export const MoveToNewMac: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('tab', { name: 'Move to a new Mac' }))
    await expect(await canvas.findByRole('button', { name: 'Save bundle…' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Open a bundle…' })).toBeVisible()
  },
}

// The width the Meadow panel leaves at a 440px container: columns give way, names wrap.
export const PanelOpen: Story = {
  decorators: [
    (Story) => (
      <div style={{ width: 440 }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(await canvas.findByRole('tab', { name: /cleanup/i }))
    await canvas.findByText('node')
    await expectTablesReadable(canvasElement)
  },
}

/** The Duplicates tab lists what is installed twice. */
export const Duplicates: Story = {
  parameters: {
    backend: {
      'app.App.FindDuplicates': () => [
        {
          id: 'formula-and-cask:docker',
          kind: 'formula-and-cask',
          name: 'docker',
          commands: ['docker'],
          judged: true,
          sizeBytes: 1_760_000_000,
          items: [
            {
              kind: 'formula',
              name: 'docker',
              fullName: 'docker',
              tap: 'homebrew/core',
              version: '28.2.2',
              path: '',
              sizeBytes: 60_000_000,
              size: '',
              linked: true,
              neededBy: [],
              appStore: false,
              removable: true,
            },
            {
              kind: 'cask',
              name: 'docker-desktop',
              fullName: 'Docker Desktop',
              tap: 'homebrew/cask',
              version: '4.42.0',
              path: '',
              sizeBytes: 1_700_000_000,
              size: '',
              linked: false,
              neededBy: [],
              appStore: false,
              removable: true,
            },
          ],
        },
      ],
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('tab', { name: 'Duplicates' }))
    await expect(await canvas.findByRole('heading', { name: 'docker' })).toBeVisible()
    await expect(canvas.getAllByRole('button', { name: /^Keep this one/ })).toHaveLength(2)
  },
}
