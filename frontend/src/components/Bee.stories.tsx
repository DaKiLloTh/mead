import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import Bee, { BEE_POSES, Honeycomb, type BeePose } from './Bee'

const meta: Meta<typeof Bee> = {
  title: 'Components/Bee',
  component: Bee,
  args: { pose: 'smirk', size: 120 },
}
export default meta

type Story = StoryObj<typeof Bee>

export const Smirk: Story = {
  play: async ({ canvasElement }) => {
    const svg = canvasElement.querySelector('svg')!
    await expect(svg.getAttribute('aria-hidden')).toBe('true')
  },
}
export const Smug: Story = { args: { pose: 'smug' } }
export const Annoyed: Story = { args: { pose: 'annoyed' } }
export const Guard: Story = { args: { pose: 'guard' } }
export const Buzz: Story = { args: { pose: 'buzz' } }
export const Hero: Story = { args: { pose: 'hero', size: 200 } }

export const Labelled: Story = {
  args: { label: 'mead bee' },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('img', { name: 'mead bee' })).toBeInTheDocument()
  },
}

function Sheet({ theme }: { theme: 'light' | 'dark' }) {
  return (
    <div data-theme={theme} className="bg-base-100 text-base-content p-6 flex flex-wrap gap-6 items-end">
      {BEE_POSES.map((pose: BeePose) => (
        <figure key={pose} className="m-0 text-center text-sm">
          <Bee pose={pose} size={110} />
          <figcaption>{pose}</figcaption>
        </figure>
      ))}
      <div className="relative grid place-items-center" style={{ width: 200, height: 150 }}>
        <Honeycomb className="absolute inset-0" />
        <Bee pose="smirk" size={88} className="relative" />
      </div>
    </div>
  )
}

/** Every pose and the honeycomb patch on the light theme. */
export const AllPosesLight: Story = {
  render: () => <Sheet theme="light" />,
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelectorAll('svg.bee').length).toBe(BEE_POSES.length + 1)
  },
}

/** Every pose on the dark theme; the outline switches to muted cream so it stays visible. */
export const AllPosesDark: Story = {
  render: () => <Sheet theme="dark" />,
  play: async ({ canvasElement }) => {
    const edge = getComputedStyle(canvasElement.querySelector('[data-theme="dark"]')!).getPropertyValue('--bee-edge')
    await expect(edge.trim().toLowerCase()).toBe('#bbab8e')
  },
}

/**
 * The browser API can't emulate prefers-reduced-motion from a story (the real-app Playwright run does that),
 * so this checks the stylesheet stops the buzz and hero animation, leaving the still frame.
 */
export const ReducedMotionStillFrame: Story = {
  args: { pose: 'buzz' },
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
    const css = rules.join('\n')
    await expect(css).toContain('.bee-all')
    await expect(css).toMatch(/\.bee-wings \{ animation: auto .* !important/)
  },
}
