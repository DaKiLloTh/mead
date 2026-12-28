import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, userEvent, waitFor } from 'storybook/test'
import HouseRules from './HouseRules'
import { resetHouseRulesForTests, showHouseRules } from '../context/HouseRulesSignal'
import { expectNoA11yViolations } from '../test/axe'

const state = (rules: string[], on = true) => ({ rules, on, maxRules: 20, maxLength: 200 })

/** What the fake Go side holds, so a story that is shown again finds what it saved. */
let held = state([])
const keeping = {
  'app.App.HouseRules': () => held,
  'app.App.SetHouseRules': (rules: string[], on: boolean) => (held = state(rules, on)),
}
const meta: Meta<typeof HouseRules> = {
  title: 'Components/HouseRules',
  component: HouseRules,
  beforeEach: () => {
    held = state([])
    resetHouseRulesForTests()
  },
  parameters: { backend: keeping },
  decorators: [
    (Story) => (
      <div className="max-w-2xl">
        <Story />
      </div>
    ),
  ],
}
export default meta

type Story = StoryObj<typeof HouseRules>

export const Empty: Story = {
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByTestId('house-rules-empty')).toBeVisible()
    // Suggestions are offered, never pre-filled.
    await expect(canvas.queryAllByTestId('house-rule')).toHaveLength(0)
    await expect(canvas.getByLabelText('New rule')).toHaveValue('')
    await expect(canvas.getByTestId('house-rules-suggestions')).toBeVisible()
    // It says where the rules go, and that they can only restrict.
    await expect(canvas.getByTestId('house-rules-privacy')).toHaveTextContent(/assistant's provider/)
    await expect(canvas.getByText(/They can only make Meadow more careful/)).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

export const AddsARuleWithTheKeyboard: Story = {
  play: async ({ canvas }) => {
    const input = await canvas.findByLabelText('New rule')
    input.focus()
    await userEvent.type(input, 'I use pyenv, never suggest brew python{Enter}')
    await waitFor(() => expect(canvas.getAllByTestId('house-rule')).toHaveLength(1))
    await expect(canvas.getByTestId('house-rule')).toHaveTextContent('I use pyenv, never suggest brew python')
    await expect(canvas.getByLabelText('New rule')).toHaveValue('')
    await expect(canvas.getByTestId('house-rules-count')).toHaveTextContent('1 of 20 rules')
    // Focus stays in the box for the next rule.
    await expect(canvas.getByLabelText('New rule')).toHaveFocus()
  },
}

export const AddsASuggestion: Story = {
  play: async ({ canvas }) => {
    const text = "Don't upgrade postgresql. I upgrade it by hand."
    await userEvent.click(await canvas.findByRole('button', { name: `+ ${text}` }))
    await waitFor(() => expect(canvas.getByTestId('house-rule')).toHaveTextContent(text))
    await expect(canvas.getByTestId('house-rules-suggestions').querySelectorAll('button')).toHaveLength(3)
    await expect(canvas.queryByRole('button', { name: `+ ${text}` })).toBeNull()
  },
}

const some = ['Never upgrade postgresql. I do it by hand.', 'Prefer casks over formulae for apps with a window.']

export const WithRules: Story = {
  beforeEach: () => {
    held = state(some)
  },
  play: async ({ canvas, canvasElement }) => {
    await waitFor(() => expect(canvas.getAllByTestId('house-rule')).toHaveLength(2))
    await expect(canvas.getByRole('checkbox', { name: 'Use house rules' })).toBeChecked()
    await expectNoA11yViolations(canvasElement)
  },
}

export const EditsAndDeletes: Story = {
  beforeEach: () => {
    held = state(some)
  },
  play: async ({ canvas }) => {
    await waitFor(() => expect(canvas.getAllByTestId('house-rule')).toHaveLength(2))
    await userEvent.click(canvas.getByRole('button', { name: `Edit: ${some[1]}` }))
    const box = await canvas.findByRole('textbox', { name: 'Edit' })
    await waitFor(() => expect(box).toHaveFocus())
    await userEvent.clear(box)
    await userEvent.type(box, 'Prefer casks for GUI apps{Enter}')
    await waitFor(() => expect(canvas.getAllByTestId('house-rule')[1]).toHaveTextContent('Prefer casks for GUI apps'))
    // Escape leaves an edit alone.
    await userEvent.click(canvas.getByRole('button', { name: 'Edit: Prefer casks for GUI apps' }))
    const again = await canvas.findByRole('textbox', { name: 'Edit' })
    await userEvent.type(again, ' and more{Escape}')
    await waitFor(() => expect(canvas.queryByRole('textbox', { name: 'Edit' })).toBeNull())
    await expect(canvas.getAllByTestId('house-rule')[1]).toHaveTextContent('Prefer casks for GUI apps')
    await userEvent.click(canvas.getByRole('button', { name: `Delete: ${some[0]}` }))
    await waitFor(() => expect(canvas.getAllByTestId('house-rule')).toHaveLength(1))
    await expect(canvas.getByLabelText('New rule')).toHaveFocus()
  },
}

export const OffKeepsTheRules: Story = {
  beforeEach: () => {
    held = state(some, false)
  },
  play: async ({ canvas }) => {
    await waitFor(() => expect(canvas.getAllByTestId('house-rule')).toHaveLength(2))
    const sw = canvas.getByRole('checkbox', { name: 'Use house rules' })
    await expect(sw).not.toBeChecked()
    await userEvent.click(sw)
    await waitFor(() => expect(sw).toBeChecked())
  },
}

const long = 'Never suggest a package from a tap I have not added myself, and when you must, name the tap and why. '
  .repeat(2)
  .trim()
export const LongRules: Story = {
  beforeEach: () => {
    held = state([long, 'x'.repeat(190) + ' unbroken'.repeat(1), 'Short one'])
  },
  play: async ({ canvas, canvasElement }) => {
    await waitFor(() => expect(canvas.getAllByTestId('house-rule')).toHaveLength(3))
    // Long text wraps inside the card rather than pushing the buttons off.
    const card = canvasElement.querySelector('[data-testid="house-rules"]') as HTMLElement
    await expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth)
    await expectNoA11yViolations(canvasElement)
  },
}

export const Full: Story = {
  beforeEach: () => {
    held = state(Array.from({ length: 20 }, (_, i) => `Rule number ${i + 1}`))
  },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByTestId('house-rules-full')).toBeVisible()
    await expect(canvas.queryByLabelText('New rule')).toBeNull()
    await expect(canvas.getByTestId('house-rules-count')).toHaveTextContent('20 of 20 rules')
    await expectNoA11yViolations(canvasElement)
  },
}

export const RefusedSave: Story = {
  parameters: {
    backend: {
      'app.App.SetHouseRules': () => {
        throw new Error('"use pyenv" is already a rule')
      },
    },
  },
  play: async ({ canvas }) => {
    const input = await canvas.findByLabelText('New rule')
    await userEvent.type(input, 'use pyenv{Enter}')
    await expect(await canvas.findByText(/already a rule/)).toBeVisible()
    // What was typed is kept.
    await expect(input).toHaveValue('use pyenv')
  },
}

export const BroughtIntoViewFromTheChat: Story = {
  play: async ({ canvas }) => {
    await canvas.findByTestId('house-rules-empty')
    showHouseRules()
    await waitFor(() => expect(canvas.getByTestId('house-rules')).toHaveFocus())
  },
}
