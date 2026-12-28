import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, userEvent, waitFor } from 'storybook/test'
import GuideCursor from './GuideCursor'
import AssistantPanel from './AssistantPanel'
import { dismissPointer, pointAt, pointingSignal, resetGuideCursorForTests } from '../context/GuideCursorSignal'
import { prepareScriptedChat, runTour, type TourStep } from '../context/GuideTour'
import { chatSignal, panelOpenSignal, resetChatForTests } from '../context/AssistantChatSignal'
import { resetScreenForTests, screenViewSignal } from '../context/ScreenContextSignal'
import { expectNoA11yViolations } from '../test/axe'

// A small page that has a few of the app's guide ids, so the pointer has something to point at.
function Page({ children }: { children?: preact.ComponentChildren }) {
  return (
    <div className="bg-base-100 text-base-content min-h-[560px] w-[760px] p-6 relative">
      <nav aria-label="Demo sidebar" className="flex gap-2 mb-6">
        <button type="button" data-guide="nav-installed" className="btn btn-sm">
          Installed
        </button>
        <button type="button" data-guide="nav-updates" className="btn btn-sm">
          Updates
        </button>
      </nav>
      <div className="flex items-center gap-3">
        <label className="input input-sm w-64">
          <input
            type="text"
            data-guide="installed-filter"
            placeholder="Filter installed packages"
            aria-label="Filter"
          />
        </label>
        <button type="button" data-guide="updates-upgrade-all" className="btn btn-sm btn-primary">
          Upgrade all
        </button>
      </div>
      <div className="h-[420px]" />
      <button type="button" data-guide="maintenance-doctor" className="btn btn-sm btn-primary">
        Run doctor
      </button>
      {children}
    </div>
  )
}

const meta: Meta<typeof GuideCursor> = {
  title: 'Components/GuideCursor',
  component: GuideCursor,
  beforeEach: () => {
    resetGuideCursorForTests()
    resetScreenForTests()
    resetChatForTests()
    screenViewSignal.value = 'updates'
    return () => dismissPointer()
  },
  decorators: [
    (Story) => (
      <Page>
        <Story />
      </Page>
    ),
  ],
}
export default meta
type Story = StoryObj<typeof GuideCursor>

const ring = () => document.querySelector('[data-testid="guide-ring"]') as HTMLElement
const tip = () => document.querySelector('[data-testid="guide-tip"]') as HTMLElement

export const PointsAtAButton: Story = {
  play: async ({ canvasElement }) => {
    const r = await pointAt('updates-upgrade-all', 'Press this to upgrade everything', 60_000)
    await expect(r.ok).toBe(true)
    await waitFor(() => expect(ring()).toBeTruthy())
    await expect(tip()).toHaveTextContent('Press this to upgrade everything')
    const target = canvasElement.querySelector('[data-guide="updates-upgrade-all"]')!.getBoundingClientRect()
    const box = ring().getBoundingClientRect()
    await expect(Math.abs(box.left - (target.left - 4))).toBeLessThan(2)
    await expect(Math.abs(box.width - (target.width + 8))).toBeLessThan(2)
    // The control is not clicked, focused or covered.
    await expect(document.activeElement).not.toBe(canvasElement.querySelector('[data-guide="updates-upgrade-all"]'))
    await expect(canvasElement.querySelector('[data-testid="guide-live"]')).toHaveTextContent(
      'Press this to upgrade everything'
    )
    await expectNoA11yViolations(canvasElement)
  },
}

export const RingsTheBoxAroundAnInput: Story = {
  play: async ({ canvasElement }) => {
    await pointAt('installed-filter', 'Type here to filter', 60_000)
    await waitFor(() => expect(ring()).toBeTruthy())
    const label = canvasElement.querySelector('label.input')!.getBoundingClientRect()
    await expect(Math.abs(ring().getBoundingClientRect().width - (label.width + 8))).toBeLessThan(2)
  },
}

export const LightTheme: Story = {
  decorators: [
    (Story) => (
      <div data-theme="light">
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    await pointAt('updates-upgrade-all', 'Upgrade everything from here', 60_000)
    await waitFor(() => expect(ring()).toBeTruthy())
    await expectNoA11yViolations(canvasElement)
  },
}

export const DarkTheme: Story = {
  decorators: [
    (Story) => (
      <div data-theme="dark">
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    await pointAt('maintenance-doctor', 'Run brew doctor here', 60_000)
    await waitFor(() => expect(ring()).toBeTruthy())
    await expectNoA11yViolations(canvasElement)
  },
}

export const ReducedMotion: Story = {
  beforeEach: () => {
    const real = window.matchMedia
    window.matchMedia = ((q: string) => ({
      matches: q.includes('prefers-reduced-motion: reduce'),
      media: q,
      addEventListener() {},
      removeEventListener() {},
    })) as unknown as typeof window.matchMedia
    return () => {
      window.matchMedia = real
    }
  },
  play: async () => {
    await pointAt('updates-upgrade-all', 'Here, with no flight', 60_000)
    await waitFor(() => expect(ring()).toBeTruthy())
    const bee = document.querySelector('[data-testid="guide-bee"]') as HTMLElement
    await expect(bee.className).not.toContain('guide-bee-flying')
    await expect(tip()).toHaveTextContent('Here, with no flight')
  },
}

export const StaysOnScreenAtTheEdge: Story = {
  play: async () => {
    await pointAt('maintenance-doctor', 'A tip near the bottom of the page still fits in the window', 60_000)
    await waitFor(() => expect(tip()).toBeTruthy())
    const t = tip().getBoundingClientRect()
    await expect(t.left).toBeGreaterThanOrEqual(0)
    await expect(t.right).toBeLessThanOrEqual(window.innerWidth)
    await expect(t.bottom).toBeLessThanOrEqual(window.innerHeight)
  },
}

export const DismissesOnEscape: Story = {
  play: async () => {
    await pointAt('nav-updates', 'Updates', 60_000)
    await waitFor(() => expect(ring()).toBeTruthy())
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(pointingSignal.value).toBeNull())
  },
}

export const OverADialog: Story = {
  decorators: [
    (Story) => (
      <div>
        <Story />
        <dialog className="modal" id="demo-dialog" aria-label="Demo dialog">
          <div className="modal-box">
            <p>A dialog is open.</p>
            <button type="button" data-guide="detail-install" className="btn btn-primary">
              Install
            </button>
          </div>
        </dialog>
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    ;(canvasElement.querySelector('#demo-dialog') as HTMLDialogElement).showModal()
    await pointAt('detail-install', 'This installs it, after you approve', 60_000)
    await waitFor(() => expect(ring()).toBeTruthy())
    // The pointer is a popover in the top layer, so it sits above the open modal dialog.
    const cursor = document.querySelector('[data-testid="guide-cursor"]') as HTMLElement
    await expect(cursor.matches(':popover-open')).toBe(true)
    ;(canvasElement.querySelector('#demo-dialog') as HTMLDialogElement).close()
  },
}

export const NotBehindAModalDialog: Story = {
  decorators: [
    (Story) => (
      <div>
        <Story />
        <dialog className="modal" id="demo-dialog" aria-labelledby="demo-dialog-title">
          <div className="modal-box">
            <h3 id="demo-dialog-title">First-run setup</h3>
            <button type="button" className="btn">
              Close
            </button>
          </div>
        </dialog>
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    const dialog = canvasElement.querySelector('#demo-dialog') as HTMLDialogElement
    dialog.showModal()
    const r = await pointAt('nav-updates', 'Click Updates', 60_000)
    await expect(r.ok).toBe(false)
    await expect(r.message).toContain('behind an open dialog ("First-run setup")')
    await expect(pointingSignal.value).toBeNull()
    await expect(ring()).toBeFalsy()
    dialog.close()
    // With the dialog closed it points.
    await expect((await pointAt('nav-updates', 'Click Updates', 60_000)).ok).toBe(true)
  },
}

export const NotUnderTheChatPanel: Story = {
  decorators: [
    (Story) => (
      <div>
        <Story />
        <div
          id="assistant-panel"
          className="absolute inset-y-0 left-0 z-20 w-64 bg-base-300 p-4"
          data-testid="demo-panel"
        >
          Chat panel
        </div>
      </div>
    ),
  ],
  play: async () => {
    const r = await pointAt('nav-updates', 'Click Updates', 60_000)
    await expect(r.ok).toBe(false)
    await expect(r.message).toContain('covered by the chat panel')
    await expect(pointingSignal.value).toBeNull()
  },
}

const TOUR: TourStep[] = [
  { openView: 'updates', point: 'updates-upgrade-all', tip: 'Upgrade everything from here', waitMs: 400 },
  { type: 'Where do I run brew doctor?', send: true, reply: 'It is in Maintenance. I will show you.' },
  { point: 'maintenance-doctor', tip: 'Run doctor here', waitMs: 400 },
]

export const SampleTour: Story = {
  decorators: [
    (Story) => (
      <div className="flex">
        <Story />
        <div className="h-[560px] w-[22rem] flex">
          <AssistantPanel />
        </div>
      </div>
    ),
  ],
  beforeEach: () => {
    prepareScriptedChat()
    panelOpenSignal.value = true
  },
  play: async ({ canvas }) => {
    const tour = runTour(TOUR, { typeMs: 4, chunkMs: 10 })
    await waitFor(() => expect(tip()).toHaveTextContent('Upgrade everything from here'), { timeout: 4000 })
    await waitFor(
      () => expect((canvas.getByLabelText('Message to Meadow') as HTMLTextAreaElement).value).toContain('Wh'),
      {
        timeout: 4000,
        interval: 10,
      }
    )
    await expect(await tour.done).toBe('finished')
    await expect(chatSignal.value.items.some((i) => i.kind === 'user')).toBe(true)
    await expect(canvas.getAllByText(/It is in Maintenance/).length).toBeGreaterThan(0)
  },
}

export const TourCanBeCancelled: Story = {
  play: async () => {
    const tour = runTour([{ point: 'nav-updates', tip: 'Updates', waitMs: 5000 }])
    await waitFor(() => expect(ring()).toBeTruthy())
    tour.cancel()
    await expect(await tour.done).toBe('cancelled')
    await waitFor(() => expect(pointingSignal.value).toBeNull())
  },
}
