import { useSignal } from '@preact/signals'
import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, waitFor } from 'storybook/test'
import PackageDetailModal from './PackageDetailModal'
import { installBackend } from '../../.storybook/mocks/wails'
import { fakePackage, defaultGoMocks } from '../../.storybook/mocks/wailsApi'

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
  pinned: boolean
  linked: boolean
  kegOnly: boolean
  autoUpdates: boolean
}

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
        pinned: args.pinned,
        linked: args.linked,
        kegOnly: args.kegOnly,
        autoUpdates: args.autoUpdates,
      }),
  })

  if (!open.value) {
    return (
      <button className="btn btn-sm" onClick={() => (open.value = true)}>
        Reopen
      </button>
    )
  }
  return (
    <PackageDetailModal
      target={{ name: args.name, isCask: args.isCask }}
      onClose={() => (open.value = false)}
      onChanged={() => {}}
    />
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
    pinned: { control: 'boolean' },
    linked: { control: 'boolean' },
    kegOnly: { control: 'boolean' },
    autoUpdates: { control: 'boolean' },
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
    pinned: false,
    linked: true,
    kegOnly: false,
    autoUpdates: false,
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

export const NotInstalled: Story = {
  args: { installed: false, linked: false },
}

export const OutdatedAndPinned: Story = {
  args: { outdated: true, pinned: true, version: '1.26.0' },
}

export const DeprecatedUnlinkedKegOnly: Story = {
  args: { deprecated: true, linked: false, kegOnly: true },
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
