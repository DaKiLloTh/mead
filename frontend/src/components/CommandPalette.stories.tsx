import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import CommandPalette from './CommandPalette'
import { chatEnabledSignal, resetChatForTests } from '../context/AssistantChatSignal'
import { installedPackagesSignal } from '../context/InstalledPackagesSignal'
import { fakePackage } from '../../.storybook/mocks/wailsApi'

const packagePool: [string, boolean][] = [
  ['wget', false],
  ['visual-studio-code', true],
  ['ffmpeg', false],
  ['docker', true],
  ['imagemagick', false],
  ['zoom', true],
  ['postgresql@16', false],
  ['iterm2', true],
]

interface StoryArgs {
  packageCount: number
}

// CommandPalette owns its open/query/selection state internally (it's a
// global Cmd+K overlay, not something a parent drives via props) -- so
// there's no `open` prop for Controls to bind to. What genuinely varies
// story to story is the seeded package list it searches, which comes from
// the shared installedPackagesSignal, so that's what packageCount controls.
//
// Getting it to render open used to simulate a real Cmd+K keydown (either
// via a play function or a mount-time effect). Both dispatch a real
// KeyboardEvent that bubbles to `window` -- which Storybook's own manager
// UI ALSO listens on globally for its own Cmd+K search shortcut, so every
// time this story mounted it was also hijacking Storybook's sidebar
// (resetting the component list, filtering it, jumping to favorites).
// CommandPalette.tsx now accepts an optional `defaultOpen` prop instead --
// harmless to the real app (App.tsx never passes it) and lets this story
// render open with zero synthetic DOM events.
const meta: Meta<StoryArgs> = {
  title: 'Components/CommandPalette',
  argTypes: {
    packageCount: { control: { type: 'range', min: 0, max: packagePool.length, step: 1 } },
  },
  args: {
    packageCount: 4,
  },
  render: (args) => {
    installedPackagesSignal.value = {
      packages: packagePool.slice(0, args.packageCount).map(([name, isCask]) => fakePackage(name, isCask)),
      loading: false,
      error: null,
    }
    return <CommandPalette defaultOpen onNavigate={fn()} />
  },
}
export default meta

type Story = StoryObj<StoryArgs>

export const Open: Story = {}

/** The chat command is listed only once the chat is turned on in Settings. */
export const WithChatCommand: Story = {
  beforeEach: () => {
    resetChatForTests()
    chatEnabledSignal.value = true
    return () => resetChatForTests()
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // It follows the pages, below the fold of the list, so it is found by typing.
    await expect(await canvas.findByRole('option', { name: 'Chat with Meadow' })).toBeInTheDocument()
    await userEvent.type(await canvas.findByRole('combobox'), 'meadow')
    await expect(canvas.getAllByRole('option')).toHaveLength(1)
    await waitFor(() => expect(canvas.getByRole('option', { name: 'Chat with Meadow' })).toBeVisible())
  },
}

/** Move to a new Mac is a command, found by what people type for it, and it opens that tab of Maintenance. */
export const MoveToNewMacCommand: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(await canvas.findByRole('combobox'), 'migrate')
    await expect(await canvas.findByRole('option', { name: 'Move to a new Mac' })).toBeInTheDocument()
    await expect(canvas.getAllByRole('option')).toHaveLength(1)
    await waitFor(() => expect(canvas.getByRole('option', { name: 'Move to a new Mac' })).toBeVisible())
  },
}

export const NoPackagesInstalled: Story = {
  args: { packageCount: 0 },
}

/** Issue #354: the selected row has a visible fill and follows ArrowDown past the visible list. */
export const KeyboardSelection: Story = {
  args: { packageCount: packagePool.length },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const input = await canvas.findByRole('combobox')
    const active = () => canvasElement.querySelector('li[data-active="true"]') as HTMLElement
    await expect(active().className).toContain('nav-active')
    for (let i = 0; i < 12; i++) await userEvent.keyboard('{ArrowDown}')
    input.focus()
    const list = canvasElement.querySelector('ul') as HTMLElement
    await waitFor(() => {
      const row = active().getBoundingClientRect()
      const box = list.getBoundingClientRect()
      expect(row.bottom).toBeLessThanOrEqual(box.bottom + 1)
      expect(row.top).toBeGreaterThanOrEqual(box.top - 1)
    })
  },
}

/** Issue #388: opened with showModal(), so the page behind is inert and focus starts in the search box. */
export const TrapsFocus: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const input = await canvas.findByRole('combobox')
    const dialog = canvasElement.querySelector('dialog') as HTMLDialogElement
    await waitFor(() => expect(dialog.matches(':modal')).toBe(true))
    await waitFor(() => expect(document.activeElement).toBe(input))
  },
}

/** Combobox and listbox: the input owns the list, and aria-activedescendant follows the arrow keys. */
export const ComboboxSemantics: Story = {
  args: { packageCount: packagePool.length },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const input = await canvas.findByRole('combobox')
    const list = await canvas.findByRole('listbox')
    await expect(input.getAttribute('aria-controls')).toBe(list.id)
    await expect(input.getAttribute('aria-expanded')).toBe('true')
    const options = canvas.getAllByRole('option')
    await expect(options[0].getAttribute('aria-selected')).toBe('true')
    await expect(input.getAttribute('aria-activedescendant')).toBe(options[0].id)
    input.focus()
    await userEvent.keyboard('{ArrowDown}')
    await waitFor(() => expect(input.getAttribute('aria-activedescendant')).toBe(options[1].id))
    await expect(options[1].getAttribute('aria-selected')).toBe('true')
    await expect(options[0].getAttribute('aria-selected')).toBe('false')
  },
}
