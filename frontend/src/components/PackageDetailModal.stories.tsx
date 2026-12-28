import { useSignal } from '@preact/signals'
import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import PackageDetailModal from './PackageDetailModal'
import { installBackend } from '../../.storybook/mocks/wails'
import { fakePackage, defaultGoMocks } from '../../.storybook/mocks/wailsApi'
import { expectNoA11yViolations } from '../test/axe'

interface StoryArgs {
  name: string
  isCask: boolean
  installed: boolean
  outdated: boolean
  homepage: string
  license: string
  version: string
  installedVersion: string
  dependencies: string
  conflictsWith: string
  caveats: string
  deprecated: boolean
  disabled: boolean
  deprecationReason: string
  deprecationReplacement: string
  pinned: boolean
  linked: boolean
  kegOnly: boolean
  autoUpdates: boolean
  upgradedFrom: string
  commands: 'on the PATH' | 'keg-only' | 'a service' | 'none' | 'very many'
}

/** What Type in Terminal was asked to type, for the stories to check. */
const typed: unknown[][] = []

const csv = (s: string) =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)

// PackageDetailModal has far more visual states than name/isCask alone can
// reach -- the earlier version of this story only controlled those two,
// because everything else the component renders (homepage vs GitHub-
// releases link, license, dependencies, deprecated/pinned/linked/kegOnly,
// caveats...) came from api.getInfo(), which was mocked to always return
// the same fakePackage() defaults regardless of args. Reconfiguring the
// GetInfo mock's response on every render, from the rest of these args,
// is what actually makes those states reachable from Controls -- spreading
// defaultGoMocks back in so the other App methods (Uses, DepsGraph, ...)
// stay mocked too, since installBackend replaces them all
// rather than merging.
function Modal(args: StoryArgs) {
  const open = useSignal(true)

  installBackend({
    ...defaultGoMocks,
    'app.App.GetUserData': () => ({
      ...(defaultGoMocks['app.App.GetUserData'] as () => object)(),
      history: args.upgradedFrom
        ? [
            {
              time: '2026-12-21T10:00:00Z',
              action: 'upgrade',
              name: args.name,
              isCask: false,
              success: true,
              from: args.upgradedFrom,
              to: args.version,
            },
          ]
        : [],
    }),
    'app.App.FormulaCommands': () => {
      const path = (c: string) => `/opt/homebrew/opt/${args.name}/bin/${c}`
      const onPath = args.commands !== 'keg-only'
      const names =
        args.commands === 'none'
          ? []
          : args.commands === 'very many'
            ? [args.name, ...Array.from({ length: 30 }, (_, i) => `${args.name}-helper-${i}`)]
            : [args.name, `${args.name}-config`]
      return {
        installed: true,
        commands: names.map((c) => ({ name: c, path: path(c), onPath, line: onPath ? c : path(c) })),
        kegOnly: args.commands === 'keg-only',
        isService: args.commands === 'a service',
      }
    },
    'app.App.OpenCommandInTerminal': (...a: unknown[]) => void typed.push(a),
    'app.App.GetInfo': () =>
      fakePackage(args.name, args.isCask, {
        installed: args.installed,
        outdated: args.outdated,
        homepage: args.homepage,
        license: args.license,
        version: args.version,
        installedVersion: args.installedVersion,
        dependencies: csv(args.dependencies),
        conflictsWith: csv(args.conflictsWith),
        caveats: args.caveats,
        deprecated: args.deprecated,
        disabled: args.disabled,
        deprecation:
          args.deprecated || args.disabled
            ? {
                disabled: args.disabled,
                reason: args.deprecationReason,
                deprecatedOn: '2025-07-19',
                disableOn: args.disabled ? '2026-07-19' : '2099-07-19',
                replacement: args.deprecationReplacement,
                replacementIsCask: false,
              }
            : null,
        pinned: args.pinned,
        linked: args.linked,
        kegOnly: args.kegOnly,
        autoUpdates: args.autoUpdates,
      }),
  })

  // The opener stays on the page while the details are open, like the rows do.
  return (
    <>
      <button className="btn btn-sm" onClick={() => (open.value = true)}>
        Reopen
      </button>
      {open.value && (
        <PackageDetailModal
          target={{ name: args.name, isCask: args.isCask }}
          onClose={() => (open.value = false)}
          onChanged={() => {}}
        />
      )}
    </>
  )
}

const meta: Meta<StoryArgs> = {
  title: 'Components/PackageDetailModal',
  argTypes: {
    name: { control: 'text' },
    isCask: { control: 'boolean' },
    installed: { control: 'boolean' },
    outdated: { control: 'boolean' },
    homepage: { control: 'text', description: 'A github.com/<owner>/<repo> URL switches Homepage → Release notes' },
    license: { control: 'text' },
    version: { control: 'text' },
    installedVersion: { control: 'text' },
    dependencies: { control: 'text', description: 'Comma-separated' },
    conflictsWith: { control: 'text', description: 'Comma-separated' },
    caveats: { control: 'text' },
    deprecated: { control: 'boolean' },
    disabled: { control: 'boolean' },
    deprecationReason: { control: 'text', description: 'A Homebrew keyword such as repo_archived, or free text' },
    deprecationReplacement: { control: 'text' },
    pinned: { control: 'boolean' },
    linked: { control: 'boolean' },
    kegOnly: { control: 'boolean' },
    autoUpdates: { control: 'boolean' },
    commands: { control: 'select', options: ['on the PATH', 'keg-only', 'a service', 'none', 'very many'] },
    upgradedFrom: {
      control: 'text',
      description: 'Records an upgrade from this version in History, which offers its previous version',
    },
  },
  args: {
    name: 'wget',
    isCask: false,
    installed: true,
    outdated: false,
    homepage: 'https://www.gnu.org/software/wget/',
    license: 'MIT',
    version: '1.25.0',
    installedVersion: '1.25.0',
    dependencies: 'openssl@3, readline',
    conflictsWith: '',
    caveats: '',
    deprecated: false,
    disabled: false,
    deprecationReason: 'unmaintained',
    deprecationReplacement: '',
    pinned: false,
    linked: true,
    kegOnly: false,
    autoUpdates: false,
    upgradedFrom: '',
    commands: 'on the PATH',
  },
  // Keyed by every arg that changes the mocked package, not just name/isCask
  // -- a plain re-render (no remount) would leave PackageDetailModal's
  // already-fetched `pkg` state stale, since it only re-fetches when
  // target's name/isCask identity changes, not when the mock's response
  // shape does.
  render: (args) => <Modal key={JSON.stringify(args)} {...args} />,
}
export default meta

type Story = StoryObj<StoryArgs>

export const Formula: Story = {}

export const Cask: Story = {
  args: {
    name: 'visual-studio-code',
    isCask: true,
    homepage: 'https://code.visualstudio.com/',
    dependencies: '',
    autoUpdates: true,
  },
}

/** A cask can be pinned, and one that updates itself says it may still update. */
export const PinnedCask: Story = {
  args: { name: 'visual-studio-code', isCask: true, dependencies: '', autoUpdates: true, pinned: true },
  play: async ({ canvas }) => {
    const button = await canvas.findByRole('button', { name: /Unpin/ })
    await waitFor(() => expect(button).toBeVisible())
    await expect(button.getAttribute('title')).toMatch(/update outside Homebrew/)
  },
}

export const ReleaseNotesFromGitHub: Story = {
  args: { homepage: 'https://github.com/homebrew/homebrew-core' },
}

/** Try it opens the panel over the details, with the exact command, and closing it returns here. */
export const TryIt: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Try it' }))
    const dialog = await canvas.findByRole('dialog', { name: /^Try / })
    await waitFor(() => expect(dialog).toBeVisible())
    await waitFor(() => expect(canvas.getByText(/--deny-network -- /)).toBeVisible())
    await userEvent.click(within(dialog).getAllByRole('button', { name: 'Close' })[0])
    await waitFor(() => expect(canvas.queryByRole('dialog', { name: /^Try / })).toBeNull())
  },
}

/** An installed formula lists its commands, each with Copy, Type in Terminal and Try it. */
export const Commands: Story = {
  play: async ({ canvas }) => {
    const list = await canvas.findByTestId('formula-commands')
    await waitFor(() => expect(within(list).getByText('wget-config')).toBeVisible())
    await expect(within(list).getAllByRole('button', { name: /^Type in Terminal: / })).toHaveLength(2)
    await expect(within(list).getAllByRole('button', { name: /^Copy wget/ })).toHaveLength(2)
    await expect(within(list).getAllByRole('button', { name: /^Try it: wget/ })).toHaveLength(2)
    await expect(within(list).getByText(/typed and not run/)).toBeVisible()
    await expectNoA11yViolations(list)
  },
}

/** Type in Terminal sends the command's name, and the app decides the line. Nothing is run. */
export const TypeInTerminal: Story = {
  play: async ({ canvas, userEvent }) => {
    typed.length = 0
    await userEvent.click(await canvas.findByRole('button', { name: 'Type in Terminal: wget-config' }))
    await waitFor(() => expect(typed).toEqual([['wget', 'wget-config']]))
  },
}

/** Try it from a command opens the panel with that program filled in. */
export const TryItFromACommand: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Try it: wget-config' }))
    const dialog = await canvas.findByRole('dialog', { name: /^Try / })
    await waitFor(() => expect(within(dialog).getByLabelText('Command')).toHaveValue('wget-config'))
  },
}

/** Keg-only: not on the PATH, so each command shows its full path and says why. */
export const CommandsKegOnly: Story = {
  args: { commands: 'keg-only', kegOnly: true },
  play: async ({ canvas }) => {
    const list = await canvas.findByTestId('formula-commands')
    await waitFor(() => expect(within(list).getByText('/opt/homebrew/opt/wget/bin/wget')).toBeVisible())
    await expect(within(list).getByText(/keg-only/)).toBeVisible()
    await expectNoA11yViolations(list)
  },
}

/** A service is started from Services, so there's no Terminal or Try it, only Copy. */
export const CommandsOfAService: Story = {
  args: { commands: 'a service' },
  play: async ({ canvas }) => {
    const list = await canvas.findByTestId('formula-commands')
    await waitFor(() => expect(within(list).getByText(/Start it from Services/)).toBeVisible())
    await expect(within(list).queryByRole('button', { name: /Type in Terminal/ })).toBeNull()
    await expect(within(list).queryByRole('button', { name: /^Try it: / })).toBeNull()
    await expect(within(list).getAllByRole('button', { name: /^Copy / })).toHaveLength(2)
  },
}

/** Dozens of helper scripts: a few show, the rest on request, and the formula's own command comes first. */
export const ManyCommands: Story = {
  args: { commands: 'very many' },
  play: async ({ canvas, userEvent }) => {
    const list = await canvas.findByTestId('formula-commands')
    await waitFor(() => expect(within(list).getAllByRole('button', { name: /^Copy / })).toHaveLength(6))
    await waitFor(() => expect(within(list).getByText('wget')).toBeVisible())
    await userEvent.click(within(list).getByRole('button', { name: 'Show all 31 commands' }))
    await expect(within(list).getAllByRole('button', { name: /^Copy / })).toHaveLength(31)
    await expectNoA11yViolations(list)
  },
}

/** A library has no commands, so the section isn't there. */
export const NoCommands: Story = {
  args: { commands: 'none' },
  play: async ({ canvas }) => {
    await canvas.findByRole('button', { name: /Uninstall/ })
    await expect(canvas.queryByTestId('formula-commands')).toBeNull()
  },
}

/** A cask is an app, so it has no Try it. */
export const CaskHasNoTryIt: Story = {
  args: { name: 'visual-studio-code', isCask: true, dependencies: '', autoUpdates: true },
  play: async ({ canvas }) => {
    await canvas.findByRole('button', { name: /Uninstall/ })
    await expect(canvas.queryByRole('button', { name: 'Try it' })).toBeNull()
  },
}

/** A package that isn't installed shows what installing it would download and take. */
export const NotInstalled: Story = {
  args: { installed: false, linked: false },
  play: async ({ canvas }) => {
    const line = await canvas.findByText('Download 391.3 KB · On disk 1.2 MB · Includes dependencies: 1')
    await waitFor(() => expect(line).toBeVisible())
  },
}

/** An installed one has no size line: there's nothing to install. */
export const InstalledHasNoSizeLine: Story = {
  play: async ({ canvas }) => {
    await canvas.findByRole('button', { name: /Uninstall/ })
    await expect(canvas.queryByText(/Download .* On disk/)).toBeNull()
  },
}

export const OutdatedAndPinned: Story = {
  args: { outdated: true, pinned: true, version: '1.26.0' },
}

export const DeprecatedUnlinkedKegOnly: Story = {
  args: { deprecated: true, linked: false, kegOnly: true },
}

/** Why it's deprecated, since when, when Homebrew disables it and what to switch to. */
export const DeprecatedWithReplacement: Story = {
  args: { name: 'asdf', deprecated: true, deprecationReason: 'repo_archived', deprecationReplacement: 'mise' },
  play: async ({ canvas }) => {
    const card = await canvas.findByRole('status', { name: 'Deprecated' })
    await waitFor(() => expect(card).toBeVisible())
    await expect(card).toHaveTextContent('its source repository was archived')
    await expect(card).toHaveTextContent('Deprecated on Jul 19, 2025.')
    await expect(card).toHaveTextContent('Homebrew will disable it on Jul 19, 2099.')
    await expect(within(card).getByRole('button', { name: 'mise' })).toBeEnabled()
  },
}

/** The switch button is reachable from the keyboard and works with the dialogs mocked as confirmed. */
export const SwitchFromKeyboard: Story = {
  args: { name: 'asdf', deprecated: true, deprecationReason: 'repo_archived', deprecationReplacement: 'mise' },
  play: async ({ canvas }) => {
    const button = await canvas.findByRole('button', { name: 'Switch to mise' })
    await waitFor(() => expect(button).toBeEnabled())
    button.focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Switch to mise' })).toBeEnabled())
  },
}

export const Disabled: Story = {
  args: { name: 'vagrant', isCask: true, disabled: true, deprecated: true, deprecationReason: 'discontinued' },
  play: async ({ canvas }) => {
    const card = await canvas.findByRole('status', { name: 'Disabled' })
    await expect(card).toHaveTextContent('Disabled on Jul 19, 2026.')
    await expect(card).toHaveTextContent("Homebrew doesn't name a replacement.")
  },
}

/** Free text from Homebrew is shown as written, however long. */
export const DeprecatedLongFreeTextReason: Story = {
  args: {
    deprecated: true,
    deprecationReplacement: 'a-very-long-replacement-formula-name-that-keeps-going',
    deprecationReason:
      'needs end-of-life Qt 5, which no longer gets security fixes and does not build on current macOS releases',
  },
}

export const WithCaveatsAndConflicts: Story = {
  args: {
    caveats:
      'This formula has an optional dependency on gnutls for TLS support.\nBash completion has been installed to...',
    conflictsWith: 'curl',
  },
}

/** A cask's settings and caches, found and ready to move to the Trash. */
export const CaskLeftoverFiles: Story = {
  args: { name: 'visual-studio-code', isCask: true, homepage: 'https://code.visualstudio.com/', dependencies: '' },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Find them' }))
    const path = await canvas.findByText('~/Library/Application Support/Code')
    // The dialog fades in.
    await waitFor(() => expect(path).toBeVisible())
    await expect(canvas.getByRole('button', { name: /Move to Trash \(464 MB\)/ })).toBeVisible()
    await expect(canvas.getByLabelText('/Library/LaunchDaemons/com.microsoft.VSCode.plist')).toBeDisabled()
  },
}

/** Installing an older version. Storybook confirms by itself, so it goes straight through. */
export const InstallOlderVersion: Story = {
  play: async ({ canvas, userEvent }) => {
    const version = await canvas.findByLabelText('Version')
    await expect(canvas.getByRole('button', { name: 'Install' })).toBeDisabled()
    await userEvent.type(version, '1.24.5')
    await userEvent.click(canvas.getByRole('button', { name: 'Install' }))
    // The box clears once it's installed.
    await waitFor(() => expect(version).toHaveValue(''))
  },
}

/** Tab stays inside the details, and Escape closes them. */
export const KeyboardFocusAndEscape: Story = {
  play: async ({ canvas, userEvent }) => {
    const dialog = (await canvas.findByRole('button', { name: 'Close' })).closest('dialog')!
    await waitFor(() => expect(dialog).toHaveAttribute('open'))
    await userEvent.tab()
    await expect(dialog.contains(document.activeElement)).toBe(true)
    for (let i = 0; i < 40; i++) {
      await userEvent.tab()
      // Past the last control focus can leave for the browser itself (the
      // body), but never reaches the page behind the dialog.
      const active = document.activeElement
      await expect(active === document.body || dialog.contains(active)).toBe(true)
    }
    // Synthetic keys don't reach the browser's own Escape handling, so send
    // the cancel event it raises. The real key is checked against the built app.
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }))
    await waitFor(() => expect(canvas.queryByRole('button', { name: 'Close' })).toBeNull())
    await expect(canvas.getByRole('button', { name: 'Reopen' })).toBeVisible()
  },
}

/** The dialog is named after the package, and its click-outside layer is not a keyboard stop. */
export const DialogIsNamed: Story = {
  play: async ({ canvas }) => {
    const dialog = await canvas.findByRole('dialog', { name: 'wget' })
    await waitFor(() => expect(dialog).toHaveAttribute('open'))
    const backdrop = dialog.querySelector('.modal-backdrop button')!
    await expect(backdrop).toHaveAttribute('tabindex', '-1')
    await expect(backdrop).toHaveAttribute('aria-hidden', 'true')
  },
}

/** Closing the details puts focus back on the control that opened them. */
export const FocusReturnsToOpener: Story = {
  play: async ({ canvas, userEvent }) => {
    const first = (await canvas.findByRole('button', { name: 'Close' })).closest('dialog')!
    await waitFor(() => expect(first).toHaveAttribute('open'))
    first.dispatchEvent(new Event('cancel', { cancelable: true }))
    await waitFor(() => expect(canvas.queryByRole('button', { name: 'Close' })).toBeNull())
    const reopen = canvas.getByRole('button', { name: 'Reopen' })
    await userEvent.click(reopen)
    const again = (await canvas.findByRole('button', { name: 'Close' })).closest('dialog')!
    await waitFor(() => expect(again).toHaveAttribute('open'))
    again.dispatchEvent(new Event('cancel', { cancelable: true }))
    await waitFor(() => expect(canvas.queryByRole('button', { name: 'Close' })).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(reopen))
  },
}

/** The tabs are one tab stop, and the arrow keys move between them and select. */
export const TabsKeyboard: Story = {
  play: async ({ canvas, userEvent }) => {
    const overview = await canvas.findByRole('tab', { name: 'Overview' })
    await expect(overview).toHaveAttribute('aria-selected', 'true')
    await expect(overview).toHaveAttribute('tabindex', '0')
    overview.focus()
    await userEvent.keyboard('{ArrowRight}')
    const deps = canvas.getByRole('tab', { name: 'Dependencies' })
    await waitFor(() => expect(deps).toHaveAttribute('aria-selected', 'true'))
    await expect(document.activeElement).toBe(deps)
    await expect(canvas.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', deps.id)
    await userEvent.keyboard('{Home}')
    await waitFor(() => expect(overview).toHaveAttribute('aria-selected', 'true'))
  },
}

/** The tag box and note have names of their own, not just placeholders. */
export const FieldsAreLabelled: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('textbox', { name: 'Add a tag and press Enter' })).toBeInTheDocument()
    await expect(canvas.getByRole('textbox', { name: 'Note' })).toBeInTheDocument()
  },
}

/** A very long name wraps instead of running under the close button. */
export const VeryLongName: Story = {
  args: { name: 'a-package-with-an-extremely-long-name-that-has-no-spaces-to-break-on-at-all-and-keeps-going' },
  play: async ({ canvas }) => {
    const title = await canvas.findByRole('heading', { level: 3 })
    const close = canvas.getByRole('button', { name: 'Close' })
    await expect(title.getBoundingClientRect().right).toBeLessThanOrEqual(close.getBoundingClientRect().left)
  },
}

/** An installed package can be added to the Brewfile mead keeps. */
export const NotInBrewfile: Story = {
  play: async ({ canvas }) => {
    const button = await canvas.findByRole('button', { name: 'Add to Brewfile' })
    await waitFor(() => expect(button).toBeVisible())
  },
}

/** One the Brewfile already lists offers to take it out. */
export const InBrewfile: Story = {
  args: { name: 'node' },
  play: async ({ canvas }) => {
    const button = await canvas.findByRole('button', { name: 'Remove from Brewfile' })
    await waitFor(() => expect(button).toBeVisible())
  },
}

/** After an upgrade mead saw, the details offer the previous version, behind a confirm. */
export const InstallVersionBeforeUpgrade: Story = {
  args: { name: 'jq', version: '1.8.2', installedVersion: '1.8.2', upgradedFrom: '1.7.1' },
  play: async ({ canvas, userEvent }) => {
    const undo = await canvas.findByRole('button', { name: /Install previous version \(1\.7\.1\)/ })
    await waitFor(() => expect(undo).toBeVisible())
    await userEvent.click(undo)
    // Storybook confirms by itself, so the install goes straight through.
    await waitFor(() => expect(undo).toBeEnabled())
  },
}

/** No upgrade in History, nothing to offer. */
export const NoPreviousVersionWithoutAnUpgrade: Story = {
  play: async ({ canvas }) => {
    await canvas.findByLabelText('Version')
    await expect(canvas.queryByRole('button', { name: /Install previous version/ })).toBeNull()
  },
}
