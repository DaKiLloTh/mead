import type { Meta, StoryObj } from '@storybook/preact-vite'
import type { Core } from 'cytoscape'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import DependencyGraph from './DependencyGraph'
import { installedPackagesSignal } from '../context/InstalledPackagesSignal'
import { fails, fakePackage } from '../../.storybook/mocks/wailsApi'

interface StoryArgs {
  name: string
  isCask: boolean
  installedNames: string
}

// `target` is a real prop, but a plain object control renders as an
// unfriendly raw-JSON editor -- splitting it into name/isCask primitive
// args gives proper text/boolean controls instead, recombined into the
// actual `target` object in render(). installedNames drives which of the
// mocked graph's nodes (see DepsGraph in .storybook/mocks/wailsApi.ts,
// which always returns <name> -> openssl@3, readline) show as installed
// (green) vs not (grey), the same coloring logic the real component uses.
const onSelectPackage = fn()

/** Waits for the graph to be drawn, and returns cytoscape's handle on it. */
async function drawn(canvasElement: HTMLElement): Promise<Core> {
  await waitFor(() => expect(canvasElement.querySelector('canvas')).not.toBeNull())
  const element = canvasElement.querySelector('.__________cytoscape_container') as Element & { _cyreg: { cy: Core } }
  return element._cyreg.cy
}

const meta: Meta<StoryArgs> = {
  title: 'Components/DependencyGraph',
  argTypes: {
    name: { control: 'text' },
    isCask: { control: 'boolean' },
    installedNames: { control: 'text', description: 'Comma-separated names treated as installed' },
  },
  args: {
    name: 'wget',
    isCask: false,
    installedNames: 'wget, openssl@3',
  },
  decorators: [
    (Story) => (
      <div style={{ width: '600px' }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    await drawn(canvasElement)
  },
  render: (args) => {
    installedPackagesSignal.value = {
      packages: args.installedNames
        .split(',')
        .map((n) => n.trim())
        .filter(Boolean)
        .map((n) => fakePackage(n, false)),
      loading: false,
      error: null,
    }
    return <DependencyGraph target={{ name: args.name, isCask: args.isCask }} onSelectPackage={onSelectPackage} />
  },
}
export default meta

type Story = StoryObj<StoryArgs>

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const cy = await drawn(canvasElement)
    await expect(cy.nodes().map((n) => [n.id(), n.data('installed')])).toEqual([
      ['wget', true],
      ['openssl@3', true],
      ['readline', false],
    ])
    await expect(cy.edges().length).toBe(2)

    // Follows what's installed without drawing the graph again.
    installedPackagesSignal.value = { packages: [fakePackage('readline', false)], loading: false, error: null }
    await waitFor(() => expect(cy.nodes('[?installed]').map((n) => n.id())).toEqual(['readline']))

    const before = cy.$id('readline').position('x')
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Force-directed' }))
    await waitFor(() => expect(cy.$id('readline').position('x')).not.toBe(before))

    cy.$id('openssl@3').emit('tap')
    await expect(onSelectPackage).toHaveBeenCalledWith({ name: 'openssl@3', isCask: false })
  },
}

export const NothingInstalled: Story = {
  args: { installedNames: '' },
}

export const NoDependencies: Story = {
  parameters: {
    backend: { 'app.App.DepsGraph': () => ({ root: 'wget', nodes: [{ name: 'wget', isCask: false }], edges: [] }) },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/no dependencies/i)).toBeVisible()
  },
}

export const Failed: Story = {
  parameters: { backend: { 'app.App.DepsGraph': fails('brew deps failed') } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('brew deps failed')).toBeVisible()
  },
}
