import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, userEvent } from 'storybook/test'
import AskMeadowButton from './AskMeadowButton'
import {
  attachedSignal,
  chatDraftSignal,
  chatEnabledSignal,
  panelOpenSignal,
  resetChatForTests,
} from '../context/AssistantChatSignal'
import { expectNoA11yViolations } from '../test/axe'

const item = { label: 'the failed job “Upgrade wget”', detail: 'failed job: Upgrade wget' }

const meta: Meta<typeof AskMeadowButton> = {
  title: 'Components/AskMeadowButton',
  component: AskMeadowButton,
  args: { item, question: 'Why did “Upgrade wget” fail, and how can I fix it?' },
  beforeEach: () => {
    resetChatForTests()
    chatEnabledSignal.value = true
  },
}
export default meta
type Story = StoryObj<typeof AskMeadowButton>

export const WithText: Story = {
  play: async ({ canvas, canvasElement }) => {
    const button = await canvas.findByRole('button', { name: 'Ask Meadow about the failed job “Upgrade wget”' })
    await expect(button).toHaveTextContent('Ask Meadow')
    await expectNoA11yViolations(canvasElement)
  },
}

export const InARow: Story = {
  args: { compact: true },
  render: (args) => (
    <table className="table">
      <tbody>
        <tr>
          <td>wget</td>
          <td>
            <AskMeadowButton {...args} />
          </td>
        </tr>
      </tbody>
    </table>
  ),
  play: async ({ canvas, canvasElement }) => {
    const button = await canvas.findByRole('button', { name: /Ask Meadow about/ })
    await expect(button).not.toHaveTextContent('Ask Meadow')
    await expectNoA11yViolations(canvasElement)
  },
}

export const OpensThePanelWithTheItem: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole('button', { name: /Ask Meadow about/ }))
    await expect(panelOpenSignal.value).toBe(true)
    await expect(chatDraftSignal.value).toBe('Why did “Upgrade wget” fail, and how can I fix it?')
    await expect(attachedSignal.value).toEqual(item)
  },
}

export const HiddenWhenMeadowIsOff: Story = {
  beforeEach: () => {
    resetChatForTests()
    chatEnabledSignal.value = false
  },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('button')).toBeNull()
  },
}
