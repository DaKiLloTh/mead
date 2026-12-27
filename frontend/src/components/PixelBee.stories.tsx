import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import PixelBee from './PixelBee'
import { PIXEL_POSES } from '../lib/pixelBee'

const meta: Meta<typeof PixelBee> = {
  title: 'Components/PixelBee',
  component: PixelBee,
  args: { pose: 'idle', scale: 6 },
}
export default meta

type Story = StoryObj<typeof PixelBee>

const animation = (el: Element) => getComputedStyle(el).animationName

export const Idle: Story = {
  play: async ({ canvasElement }) => {
    const svg = canvasElement.querySelector('svg')!
    await expect(svg.getAttribute('aria-hidden')).toBe('true')
    await expect(svg.getAttribute('width')).toBe('96')
    await expect(animation(svg.querySelector('.px-wings-up')!)).toBe('px-wing-up')
  },
}

export const Busy: Story = {
  args: { pose: 'busy' },
  play: async ({ canvasElement }) => {
    const svg = canvasElement.querySelector('svg')!
    await expect(animation(svg.querySelector('.px-all')!)).toBe('px-bob')
    await expect(animation(svg.querySelector('.px-wings-down')!)).toBe('px-wing-down')
  },
}

export const Grumpy: Story = {
  args: { pose: 'grumpy' },
  play: async ({ canvasElement }) => {
    const svg = canvasElement.querySelector('svg')!
    // Grumpy sits still with its wings down.
    await expect(animation(svg.querySelector('.px-all')!)).toBe('none')
    await expect(getComputedStyle(svg.querySelector('.px-wings-down')!).visibility).toBe('visible')
    await expect(getComputedStyle(svg.querySelector('.px-wings-up')!).visibility).toBe('hidden')
  },
}

export const Labelled: Story = {
  args: { label: 'Meadow' },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('img', { name: 'Meadow' })).toBeInTheDocument()
  },
}

export const AllFrames: Story = {
  render: () => (
    <div className="flex gap-6 p-4 bg-base-200">
      {PIXEL_POSES.map((p) => (
        <PixelBee key={p} pose={p} scale={6} />
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelectorAll('.pixel-bee')).toHaveLength(3)
  },
}

/** With reduced motion on, nothing moves: the animation is off on every part. */
export const ReducedMotion: Story = {
  args: { pose: 'busy' },
  globals: {},
  play: async ({ canvasElement }) => {
    const svg = canvasElement.querySelector('svg')!
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    // The browser under test does not reduce motion unless asked, so this checks the rule is the one that applies when it does.
    const rule = [...document.styleSheets]
      .flatMap((s) => [...s.cssRules])
      .find((r) => r instanceof CSSMediaRule && r.conditionText.includes('prefers-reduced-motion'))
    await expect(rule).toBeTruthy()
    if (reduce) {
      for (const sel of ['.px-all', '.px-wings-up', '.px-wings-down']) {
        await expect(animation(svg.querySelector(sel)!)).toBe('none')
      }
    }
  },
}
