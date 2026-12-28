import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, userEvent } from 'storybook/test'
import CodeBox from './CodeBox'
import { expectNoA11yViolations } from '../test/axe'

const LONG = Array.from(
  { length: 60 },
  (_, i) => `line ${i + 1}: /opt/homebrew/Cellar/some-package/1.2.3/lib/a/very/long/path/that/goes/on/and/on/${i}.dylib`
).join('\n')

const meta: Meta<typeof CodeBox> = {
  title: 'Components/CodeBox',
  component: CodeBox,
  args: { label: 'Dependency tree', children: LONG, className: 'max-h-40' },
  decorators: [
    (Story) => (
      <div className="w-[360px] bg-base-100 p-4">
        <Story />
      </div>
    ),
  ],
}
export default meta
type Story = StoryObj<typeof CodeBox>

export const Scrolls: Story = {
  play: async ({ canvasElement }) => {
    const box = canvasElement.querySelector('pre')!
    await expect(box.scrollWidth).toBeGreaterThan(box.clientWidth)
    await expect(box.scrollHeight).toBeGreaterThan(box.clientHeight)
    await expect(box.getAttribute('tabindex')).toBe('0')
    await expect(box.getAttribute('role')).toBe('region')
    await expect(box.getAttribute('aria-label')).toBe('Dependency tree')
    await expectNoA11yViolations(canvasElement)
  },
}

export const TakesFocus: Story = {
  play: async ({ canvasElement }) => {
    const box = canvasElement.querySelector('pre')!
    // A scrollable box that takes focus can be scrolled with the arrow keys.
    box.focus()
    await expect(document.activeElement).toBe(box)
    await userEvent.keyboard('{ArrowDown}')
    await expect(document.activeElement).toBe(box)
    await expect(box.scrollHeight).toBeGreaterThan(box.clientHeight)
  },
}

export const ShortText: Story = {
  args: { children: 'Nothing to clean up.', className: '' },
  play: async ({ canvasElement }) => {
    await expectNoA11yViolations(canvasElement)
  },
}

export const Wrapping: Story = {
  args: { nowrap: false, children: 'A long install command that wraps instead of scrolling sideways', className: '' },
}

export const Light: Story = {
  decorators: [
    (Story) => (
      <div data-theme="light">
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    await expectNoA11yViolations(canvasElement)
  },
}

export const Dark: Story = {
  decorators: [
    (Story) => (
      <div data-theme="dark">
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    await expectNoA11yViolations(canvasElement)
  },
}
