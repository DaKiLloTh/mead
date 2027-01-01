import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, fn, waitFor } from 'storybook/test'
import ConfirmBox from './ConfirmBox'
import { expectNoA11yViolations } from '../test/axe'

const app = (cask: string, name: string) => ({ cask, name, path: `/Applications/${name}.app`, bundleId: '' })

/** The box fades in; wait until it has finished so axe reads real colours. */
async function settled(root: HTMLElement) {
  const box = root.querySelector('.modal-box') as HTMLElement
  await waitFor(() => expect(getComputedStyle(box).opacity).toBe('1'))
}

const meta: Meta<typeof ConfirmBox> = {
  title: 'Components/ConfirmBox',
  component: ConfirmBox,
  args: { checked: [], onToggle: fn(), onClose: fn() },
  decorators: [
    (Story) => (
      <div
        className="modal modal-open"
        style={{
          position: 'static',
          display: 'block',
          background: 'none',
          pointerEvents: 'auto',
          opacity: 1,
          visibility: 'visible',
        }}
      >
        <Story />
      </div>
    ),
  ],
}
export default meta

type Story = StoryObj<typeof ConfirmBox>

/** No app is open: the usual two buttons, no list. */
export const NoOpenApps: Story = {
  args: { options: { title: 'Upgrade firefox?', apps: [] } },
  play: async ({ canvas, canvasElement }) => {
    await settled(canvasElement)
    await expect(canvas.getByRole('button', { name: 'Confirm' })).toBeVisible()
    await expect(canvas.queryByRole('list')).toBeNull()
    await expect(canvas.queryByText('Quit them first')).toBeNull()
    await expectNoA11yViolations(canvasElement)
  },
}

export const OneOpenApp: Story = {
  args: { options: { title: 'Upgrade firefox?', apps: [app('firefox', 'Firefox')] } },
  play: async ({ canvas, canvasElement, args, userEvent }) => {
    await settled(canvasElement)
    const list = canvas.getByRole('list', { name: 'Open right now' })
    await expect(list).toHaveTextContent('Firefox')
    await expect(canvas.getAllByText('Open')).toHaveLength(1)
    await expect(canvas.getByRole('button', { name: 'Cancel' })).toBeVisible()
    await expectNoA11yViolations(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Quit them first' }))
    await expect(args.onClose).toHaveBeenCalledWith(true, true)
  },
}

export const QuitThemMyself: Story = {
  args: { options: { title: 'Upgrade firefox?', apps: [app('firefox', 'Firefox')] } },
  play: async ({ canvas, args, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: "I'll quit them myself" }))
    await expect(args.onClose).toHaveBeenCalledWith(true, false)
  },
}

export const CancelLeavesThemOpen: Story = {
  args: { options: { title: 'Upgrade firefox?', apps: [app('firefox', 'Firefox')] } },
  play: async ({ canvas, args, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Cancel' }))
    await expect(args.onClose).toHaveBeenCalledWith(false)
  },
}

/** Upgrade all with several open apps, one with a very long name. */
export const FiveOpenApps: Story = {
  args: {
    options: {
      title: 'Upgrade everything?',
      body: 'These apps are open and would be replaced.',
      apps: [
        app('firefox', 'Firefox'),
        app('slack', 'Slack'),
        app('visual-studio-code', 'Visual Studio Code'),
        app('docker', 'Docker Desktop with an extremely long name that keeps going and going past the box'),
        app('spotify', 'Spotify'),
      ],
    },
  },
  play: async ({ canvas, canvasElement }) => {
    await settled(canvasElement)
    await expect(canvas.getAllByText('Open')).toHaveLength(5)
    await expect(canvas.getByText(/extremely long name/)).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

/** Keyboard: the buttons are reachable and Enter on one runs it. */
export const KeyboardChoice: Story = {
  args: { options: { title: 'Upgrade firefox?', apps: [app('firefox', 'Firefox')] } },
  play: async ({ canvas, args, userEvent }) => {
    canvas.getByRole('button', { name: "I'll quit them myself" }).focus()
    await userEvent.keyboard('{Enter}')
    await expect(args.onClose).toHaveBeenCalledWith(true, false)
  },
}

/** A required tick still has to be ticked before either choice works. */
export const RequiredTickBlocksBoth: Story = {
  args: {
    options: {
      title: 'Reset?',
      apps: [app('firefox', 'Firefox')],
      checkboxes: [{ label: 'Also delete my data', required: true }],
    },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('button', { name: 'Quit them first' })).toBeDisabled()
    await expect(canvas.getByRole('button', { name: "I'll quit them myself" })).toBeDisabled()
  },
}
