import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { useArgs } from 'storybook/preview-api'
import Sidebar, { navItems, type ViewKey } from './Sidebar'
import { fullscreenSignal } from '../context/FullscreenSignal'
import { capabilitiesSignal } from '../context/CapabilitiesSignal'
import { defaultCapabilities } from '../context/capabilitiesCache'
import type { Capabilities } from '../lib/api'

// Linux's capabilities per platform.Capabilities' darwin/linux
// implementations (internal/platform) -- everything this milestone gates
// is false: no App Store, no Adopt (/Applications scan), and no floating
// title bar (Wails' Linux backend always draws the window manager's own
// native decorations, see main.go's Linux options comment).
const linuxCapabilities: Capabilities = {
  hasGatekeeper: false,
  hasAppStore: false,
  hasTimeMachine: false,
  hasTouchID: false,
  hasAppAdoption: false,
  hasAppBundles: false,
  hasFinder: false,
  hasFloatingTitleBar: false,
  hasNativeToolbar: false,
  hasNativeMenus: false,
  hasSeparateWindows: false,
  hasCmdModifierKey: false,
}

type PlatformArg = 'macOS' | 'Linux'

// Sidebar reads capabilities from the real, shared capabilitiesSignal
// (populated from App.Capabilities() in the real app), not a prop -- same
// reasoning CommandPalette.stories.tsx documents for installedPackagesSignal.
// Seeding that signal directly from a Control, same pattern, is what makes
// "App Store"/"Adopt" actually disappear and the drag-region strip actually
// collapse when this story's Platform control is switched to Linux, rather
// than only rendering the macOS shape and hoping the reader takes the gating
// on faith.
interface StoryArgs {
  view: ViewKey
  outdatedCount: number
  platform: PlatformArg
  fullscreen: boolean
}

function Render(args: StoryArgs) {
  const [, updateArgs] = useArgs<StoryArgs>()
  // Render doesn't read capabilitiesSignal, so writing it here only
  // re-renders Sidebar, which does.
  capabilitiesSignal.value = {
    caps: args.platform === 'Linux' ? linuxCapabilities : defaultCapabilities,
    loading: false,
    error: null,
  }
  fullscreenSignal.value = args.fullscreen
  return <Sidebar view={args.view} outdatedCount={args.outdatedCount} onSelect={(v) => updateArgs({ view: v })} />
}

const meta: Meta<StoryArgs> = {
  title: 'Components/Sidebar',
  argTypes: {
    view: {
      control: 'select',
      options: navItems.map((item) => item.key),
    },
    fullscreen: { control: 'boolean' },
    outdatedCount: { control: { type: 'number', min: 0 } },
    platform: {
      control: 'radio',
      options: ['macOS', 'Linux'],
      description: 'Which platform.Capabilities this story seeds the shared capabilitiesSignal with.',
    },
  },
  args: {
    view: 'dashboard',
    outdatedCount: 3,
    platform: 'macOS',
    fullscreen: false,
  },
  decorators: [
    (Story) => (
      <div style={{ height: '600px', display: 'flex' }}>
        <Story />
      </div>
    ),
  ],
  render: Render,
}
export default meta

type Story = StoryObj<StoryArgs>

/** Where the logo starts, in pixels from the sidebar's left edge. */
function logoLeft(canvasElement: HTMLElement) {
  const row = canvasElement.querySelector('.drag-region')!
  return row.firstElementChild!.getBoundingClientRect().left - row.getBoundingClientRect().left
}

export const Default: Story = {
  play: async ({ canvasElement }) => {
    // Clear of the traffic lights, which end 79px in.
    await expect(logoLeft(canvasElement)).toBe(90)
  },
}

/** The logo is Meadow as still 8-bit pixel art, drawn crisp at a whole-number scale. */
export const Logo: Story = {
  play: async ({ canvasElement }) => {
    const bee = canvasElement.querySelector('.drag-region svg.pixel-bee')!
    await expect(bee.getAttribute('aria-hidden')).toBe('true')
    await expect(bee.getAttribute('width')).toBe('32')
    await expect(getComputedStyle(bee).imageRendering).toBe('pixelated')
    await expect(getComputedStyle(bee.querySelector('.px-all')!).animationName).toBe('none')
  },
}

/** macOS hides the traffic lights in full screen, so the logo moves left. */
export const FullScreen: Story = {
  args: { fullscreen: true },
  play: async ({ canvasElement }) => {
    await expect(logoLeft(canvasElement)).toBe(16)
  },
}

/** Extra Large text in a short window: the list scrolls, and Settings stays pinned below it. */
export const XLShortWindow: Story = {
  args: { view: 'history' },
  decorators: [
    (Story) => (
      <div style={{ height: '420px', display: 'flex' }}>
        <Story />
      </div>
    ),
  ],
  beforeEach: () => {
    const root = document.documentElement
    const before = root.style.fontSize
    root.style.fontSize = '20px'
    return () => {
      root.style.fontSize = before
    }
  },
  play: async ({ canvas }) => {
    const nav = canvas.getByRole('navigation')
    const settings = within(nav).getByRole('button', { name: 'Settings' })
    const history = within(nav).getByRole('button', { name: 'History' })
    const list = history.closest('div.overflow-y-auto')!
    await expect(list.scrollHeight).toBeGreaterThan(list.clientHeight)
    // The list is scrolled to the end, so the top fade shows and the bottom one is gone.
    await waitFor(() => expect(canvas.getByTestId('sidebar-fade-top')).toHaveClass('opacity-100'))
    await expect(canvas.getByTestId('sidebar-fade-bottom')).toHaveClass('opacity-0')
    // The active item (History) is scrolled into view, clear of the pinned Settings item.
    await expect(history.getBoundingClientRect().bottom).toBeLessThanOrEqual(settings.getBoundingClientRect().top + 1)
    // Focusing the first item brings it back, and the last stays reachable by focus.
    within(nav).getByRole('button', { name: 'Dashboard' }).focus()
    history.focus()
    await expect(history.getBoundingClientRect().bottom).toBeLessThanOrEqual(settings.getBoundingClientRect().top + 1)
    await expect(history.getBoundingClientRect().top).toBeGreaterThanOrEqual(nav.getBoundingClientRect().top)
  },
}

/** Short window: more items below the fold show a fade at the bottom edge, and none at the top. */
export const ScrollCue: Story = {
  decorators: [
    (Story) => (
      <div style={{ height: '360px', display: 'flex' }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas }) => {
    await waitFor(() => expect(canvas.getByTestId('sidebar-fade-bottom')).toHaveClass('opacity-100'))
    await expect(canvas.getByTestId('sidebar-fade-top')).toHaveClass('opacity-0')
    const list = canvas.getByTestId('sidebar-list')
    list.scrollTop = list.scrollHeight
    await waitFor(() => expect(canvas.getByTestId('sidebar-fade-bottom')).toHaveClass('opacity-0'))
    await expect(canvas.getByTestId('sidebar-fade-top')).toHaveClass('opacity-100')
  },
}

export const NothingOutdated: Story = {
  args: { outdatedCount: 0 },
}

// Demonstrates milestone 1 of issue #105's capability gating for real: the
// App Store and Adopt nav items are absent (not disabled, not grayed out --
// genuinely not rendered, see navCapabilities.ts), and the logo isn't moved
// over for traffic lights, since Linux has its own title bar.
export const LinuxPlatform: Story = {
  args: { platform: 'Linux' },
  play: async ({ canvasElement }) => {
    await expect(logoLeft(canvasElement)).toBe(16)
  },
}

/** Items are buttons: Tab reaches them, Enter switches view and the current one is marked. */
export const KeyboardNavigation: Story = {
  args: { view: 'dashboard' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('button', { name: /Dashboard/ })).toHaveAttribute('aria-current', 'page')
    await userEvent.tab()
    await expect(canvas.getByRole('button', { name: /Dashboard/ })).toHaveFocus()
    await userEvent.tab()
    await expect(canvas.getByRole('button', { name: /Installed/ })).toHaveFocus()
  },
}

/** Every highlight spans the full menu and the Updates count sits at the right edge. */
export const HighlightWidth: Story = {
  args: { view: 'updates' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const active = canvas.getByRole('button', { name: /Updates/ })
    const other = canvas.getByRole('button', { name: /Search/ })
    await expect(Math.round(active.getBoundingClientRect().width)).toBe(Math.round(other.getBoundingClientRect().width))
    const badge = active.querySelector('.badge')!.getBoundingClientRect()
    await expect(active.getBoundingClientRect().right - badge.right).toBeLessThan(20)
  },
}

/** The sidebar is a labelled navigation landmark and keyboard focus draws a 2px outline. */
export const LandmarkAndFocusRing: Story = {
  args: { view: 'dashboard' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('navigation', { name: 'Main navigation' })).toBeVisible()
    await userEvent.tab()
    const focused = canvas.getByRole('button', { name: /Dashboard/ })
    await expect(focused).toHaveFocus()
    const cs = getComputedStyle(focused)
    await expect(cs.outlineStyle).toBe('solid')
    await expect(parseFloat(cs.outlineWidth)).toBe(2)
  },
}

/** Current item: tinted, with the gold marker on the sidebar edge. The Updates count is a honey pill. */
export const ActiveItemAndCount: Story = {
  args: { view: 'updates', outdatedCount: 12 },
  play: async ({ canvas }) => {
    const nav = canvas.getByRole('navigation')
    const current = within(nav).getByRole('button', { name: /Updates/ })
    await expect(current).toHaveAttribute('aria-current', 'page')
    await expect(current.className).toContain('menu-active')
    await expect(current.querySelector('.badge')?.textContent).toBe('12')
    await expect(within(nav).getByRole('button', { name: 'Installed' })).not.toHaveAttribute('aria-current')
  },
}
