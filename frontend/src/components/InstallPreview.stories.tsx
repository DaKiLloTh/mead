import { useSignal } from '@preact/signals'
import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import { InstallPreviewDialog, InstallSizeLine } from './InstallPreview'
import { fails } from '../../.storybook/mocks/wailsApi'
import { fakeCaskPreview, fakeInstallPreview, fakeRiskyPreview, previewItem } from '../test/installPreviewFixtures'
import { expectNoA11yViolations } from '../test/axe'

interface Args {
  name: string
  isCask: boolean
  onCancel: () => void
  onInstall: () => void
}

function Host({ name, isCask, onCancel, onInstall }: Args) {
  const open = useSignal(true)
  return (
    <>
      <button className="btn btn-sm" onClick={() => (open.value = true)}>
        Reopen
      </button>
      {open.value && (
        <InstallPreviewDialog
          name={name}
          isCask={isCask}
          onCancel={() => {
            open.value = false
            onCancel()
          }}
          onInstall={() => {
            open.value = false
            onInstall()
          }}
        />
      )}
    </>
  )
}

const meta: Meta<Args> = {
  title: 'Components/InstallPreview',
  args: { name: 'zbar', isCask: false, onCancel: fn(), onInstall: fn() },
  render: (args) => <Host key={args.name} {...args} />,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<Args>

const dialog = (canvasElement: HTMLElement) => canvasElement.ownerDocument.querySelector('dialog') as HTMLDialogElement
/** Waits for an element to finish fading in, since the dialog opens with a transition. */
async function seen(el: HTMLElement | Promise<HTMLElement>) {
  const found = await el
  await waitFor(() => expect(found).toBeVisible())
  return found
}

/** The queries for the dialog, once it has opened (it opens just after it renders). */
async function opened(canvasElement: HTMLElement) {
  await waitFor(() => expect(dialog(canvasElement)?.open).toBe(true))
  // The box fades in, and axe measures colours against what's drawn.
  await waitFor(() => {
    const box = dialog(canvasElement).querySelector('.modal-box') as HTMLElement
    expect(getComputedStyle(dialog(canvasElement)).opacity).toBe('1')
    expect(getComputedStyle(box).opacity).toBe('1')
  })
  return within(dialog(canvasElement))
}

/** A formula with one missing dependency: totals, then each package with its sizes. */
export const Default: Story = {
  play: async ({ canvasElement, args }) => {
    const d = await opened(canvasElement)
    await seen(d.findByRole('heading', { name: 'Install zbar?' }))
    await seen(d.findByText('liblqr'))
    await seen(d.getByText('Also installs: 1'))
    // Download and on-disk totals, and each package's own.
    await expect(d.getAllByText('391.3 KB').length).toBeGreaterThan(0)
    await expect(d.getAllByText('1.2 MB').length).toBeGreaterThan(0)
    await seen(d.getByText('324.7 KB'))
    await seen(d.getByText('66.6 KB'))
    await expect(d.getAllByText('Build attested')).toHaveLength(2)
    await expect(d.getByRole('button', { name: 'Install' })).toBeEnabled()
    await expectNoA11yViolations(dialog(canvasElement))
    await userEvent.click(d.getByRole('button', { name: 'Install' }))
    await expect(args.onInstall).toHaveBeenCalledOnce()
  },
}

/** Held until the play function lets the late vulnerability check answer, so no timer decides what is on screen. */
const noop = () => {}
let releaseVulns: () => void = noop

/** The vulnerability check comes after the rest, so the sizes show first. */
export const VulnerabilitiesCheckedLater: Story = {
  args: { name: 'later' },
  parameters: {
    backend: {
      'app.App.PreviewInstall': () =>
        fakeInstallPreview({
          items: [previewItem('later', { vulns: { state: 'pending', open: 0, patched: 0 } })],
        }),
      'app.App.PreviewInstallVulns': async () => {
        await new Promise<void>((r) => (releaseVulns = r))
        return {
          later: { state: 'checked', open: 3, patched: 1, highest: 'critical', ids: ['CVE-1', 'CVE-2', 'CVE-3'] },
        }
      },
    },
  },
  play: async ({ canvasElement }) => {
    const d = await opened(canvasElement)
    await seen(d.findByText('Checking vulnerabilities', {}, { timeout: 10000 }))
    await expect(d.getByRole('button', { name: 'Install' })).toBeEnabled()
    // The check has been asked for by now; let it answer.
    await waitFor(() => expect(releaseVulns).not.toBe(noop), { timeout: 10000 })
    releaseVulns()
    releaseVulns = noop
    await seen(d.findByText('Vulnerabilities: 3', {}, { timeout: 10000 }))
    await expect(d.queryByText('Checking vulnerabilities')).toBeNull()
    await expectNoA11yViolations(dialog(canvasElement))
  },
}

/** An app: the download is sized, what it takes on disk isn't known and the reason is available. */
export const CaskThatAsksForYourPassword: Story = {
  args: { name: 'zoom', isCask: true },
  parameters: { backend: { 'app.App.PreviewInstall': () => fakeCaskPreview() } },
  play: async ({ canvasElement }) => {
    const d = await opened(canvasElement)
    await expect((await d.findAllByText('169.4 MB')).length).toBeGreaterThan(0)
    await seen(d.getByText('Asks for your password'))
    await expect(d.getAllByText('Unknown').length).toBeGreaterThan(0)
    await expect(d.getByText(/Homebrew doesn't publish how much space a cask takes/)).toBeInTheDocument()
    await expect(d.queryByText('Build attested')).toBeNull()
    await expectNoA11yViolations(dialog(canvasElement))
  },
}

/** Builds from source, an untrusted tap and open vulnerabilities: the things to know first. */
export const RiskyPackage: Story = {
  args: { name: 'tool' },
  parameters: { backend: { 'app.App.PreviewInstall': () => fakeRiskyPreview() } },
  play: async ({ canvasElement }) => {
    const d = await opened(canvasElement)
    await seen(d.findByText('Builds from source'))
    await seen(d.getByText('Untrusted tap'))
    await seen(d.getByText('Vulnerabilities: 2'))
    await seen(d.getByText('From someone/tap'))
    // Nothing is sized, and the totals say so instead of showing zero.
    await expect(d.getAllByText('Unknown').length).toBeGreaterThanOrEqual(2)
    await expectNoA11yViolations(dialog(canvasElement))
  },
}

/** A total that only counts some of the packages says so. */
export const PartialTotal: Story = {
  args: { name: 'partial' },
  parameters: {
    backend: {
      'app.App.PreviewInstall': () =>
        fakeInstallPreview({
          items: [
            previewItem('partial'),
            previewItem('other', { requested: false, download: { known: false, bytes: 0, reason: 'no header' } }),
          ],
          download: { bytes: 324658, human: '324.7 KB', known: 1, unknown: 1 },
        }),
    },
  },
  play: async ({ canvasElement }) => {
    const d = await opened(canvasElement)
    await seen(d.findByText('At least 324.7 KB'))
  },
}

/** What's asked for is already here: it says so and adds nothing. */
export const AlreadyInstalled: Story = {
  args: { name: 'wget' },
  parameters: {
    backend: {
      'app.App.PreviewInstall': () =>
        fakeInstallPreview({
          items: [previewItem('wget', { alreadyInstalled: true })],
          download: { bytes: 0, known: 0, unknown: 0 },
          onDisk: { bytes: 0, known: 0, unknown: 0 },
        }),
    },
  },
  play: async ({ canvasElement }) => {
    const d = await opened(canvasElement)
    await seen(d.findByText(/Already installed/))
    await expect(d.queryByText('Nothing else needs installing.')).toBeNull()
  },
}

/** Size lookups turned off in Settings, and brew couldn't say what's missing. */
export const LookupsOffAndPlanUnknown: Story = {
  args: { name: 'plain' },
  parameters: {
    backend: {
      'app.App.PreviewInstall': () =>
        fakeInstallPreview({
          items: [
            previewItem('plain', {
              download: { known: false, bytes: 0, reason: "mead's size lookups are turned off in Settings" },
              disk: { known: false, bytes: 0, reason: "mead's size lookups are turned off in Settings" },
            }),
          ],
          download: { bytes: 0, known: 0, unknown: 1 },
          onDisk: { bytes: 0, known: 0, unknown: 1 },
          lookupsOff: true,
          planReason: 'Error: Unknown option: --dry-run',
        }),
    },
  },
  play: async ({ canvasElement }) => {
    const d = await opened(canvasElement)
    await seen(d.findByText(/Size lookups are off in Settings/))
    await seen(d.getByText(/Couldn't tell which dependencies are missing \(Error: Unknown option: --dry-run\)/))
    await expectNoA11yViolations(dialog(canvasElement))
  },
}

/** While it's being worked out: a skeleton, and Install waits. */
export const Loading: Story = {
  args: { name: 'slow' },
  parameters: { backend: { 'app.App.PreviewInstall': () => new Promise(() => {}) } },
  play: async ({ canvasElement, args }) => {
    const d = await opened(canvasElement)
    await expect(await d.findByText('Working out what this will install')).toBeInTheDocument()
    await expect(d.getByRole('button', { name: 'Install' })).toBeDisabled()
    await expect(canvasElement.ownerDocument.querySelectorAll('dialog .skeleton').length).toBeGreaterThan(0)
    await expectNoA11yViolations(dialog(canvasElement))
    await userEvent.click(d.getByRole('button', { name: 'Cancel' }))
    await expect(args.onCancel).toHaveBeenCalledOnce()
  },
}

/** If it can't be worked out, installing is still possible. */
export const CouldntBeWorkedOut: Story = {
  args: { name: 'broken' },
  parameters: { backend: { 'app.App.PreviewInstall': fails('brew is not installed') } },
  play: async ({ canvasElement, args }) => {
    const d = await opened(canvasElement)
    await seen(d.findByText("Couldn't work out what this will install"))
    await seen(d.getByText(/brew is not installed/))
    await waitFor(() => expect(d.getByRole('button', { name: 'Install' })).toBeEnabled())
    await expectNoA11yViolations(dialog(canvasElement))
    await userEvent.click(d.getByRole('button', { name: 'Install' }))
    await expect(args.onInstall).toHaveBeenCalledOnce()
  },
}

/** Very long names wrap instead of pushing the sizes out of the dialog. */
export const LongNames: Story = {
  args: { name: 'a-package-with-a-really-long-name-that-goes-on-and-on-and-on-and-on-and-on-and-on' },
  parameters: {
    backend: {
      'app.App.PreviewInstall': () =>
        fakeInstallPreview({
          items: [
            previewItem('a-package-with-a-really-long-name-that-goes-on-and-on-and-on-and-on-and-on-and-on', {
              version: '12.345.678_9',
              tap: 'a-very-long-user-name/a-very-long-tap-name-too',
              trust: { state: 'untrusted' },
              build: 'source',
              buildReason: 'no bottle',
              needsAdmin: true,
            }),
          ],
        }),
    },
  },
  play: async ({ canvasElement }) => {
    const box = dialog(canvasElement).querySelector('.modal-box') as HTMLElement
    await within(box).findByText(/Untrusted tap/)
    await expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth)
    await expectNoA11yViolations(dialog(canvasElement))
  },
}

/** Escape closes it without installing. */
export const EscapeCancels: Story = {
  args: { name: 'escape' },
  play: async ({ canvasElement, args }) => {
    const d = await opened(canvasElement)
    await d.findByRole('heading', { name: 'Install escape?' })
    // Synthetic keys don't reach the browser's own Escape handling, so send the cancel event it raises.
    dialog(canvasElement).dispatchEvent(new Event('cancel', { cancelable: true }))
    await waitFor(() => expect(args.onCancel).toHaveBeenCalledOnce())
    await expect(args.onInstall).not.toHaveBeenCalled()
  },
}

function SizeLineHost({ name, isCask }: { name: string; isCask: boolean }) {
  return (
    <div className="max-w-xl p-4">
      <InstallSizeLine name={name} isCask={isCask} />
    </div>
  )
}

/** The line of sizes in a package's details. */
export const SizeLine: StoryObj<{ name: string; isCask: boolean }> = {
  args: { name: 'zbar', isCask: false },
  render: (args) => <SizeLineHost key={args.name} {...args} />,
  play: async ({ canvas }) => {
    await seen(canvas.findByText('Download 391.3 KB · On disk 1.2 MB · Includes dependencies: 1'))
  },
}

export const SizeLineWithUnknowns: StoryObj<{ name: string; isCask: boolean }> = {
  args: { name: 'zoom', isCask: true },
  render: (args) => <SizeLineHost key={args.name} {...args} />,
  parameters: { backend: { 'app.App.PreviewInstall': () => fakeCaskPreview() } },
  play: async ({ canvas }) => {
    await seen(canvas.findByText('Download 169.4 MB · On disk Unknown'))
  },
}

export const SizeLineHiddenWhenItFails: StoryObj<{ name: string; isCask: boolean }> = {
  args: { name: 'nothing', isCask: false },
  render: (args) => <SizeLineHost key={args.name} {...args} />,
  parameters: { backend: { 'app.App.PreviewInstall': fails('offline') } },
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(canvasElement.querySelector('.skeleton')).toBeNull())
    await expect(canvasElement.querySelector('p')).toBeNull()
  },
}
