import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, userEvent, waitFor } from 'storybook/test'
import ChatSetting from './ChatSetting'
import { fails } from '../../.storybook/mocks/wailsApi'
import { chatSettingsErrorSignal, resetChatForTests } from '../context/AssistantChatSignal'
import { expectNoA11yViolations } from '../test/axe'

const agents = [
  { id: 'claude', name: 'Claude Code', path: '/opt/homebrew/bin/claude-agent-acp' },
  { id: 'gemini', name: 'Gemini CLI', path: '/opt/homebrew/bin/gemini' },
]

const meta: Meta<typeof ChatSetting> = {
  title: 'Components/ChatSetting',
  component: ChatSetting,
  beforeEach: resetChatForTests,
  parameters: {
    backend: {
      'app.App.ChatSettings': () => ({ enabled: false, agent: '' }),
      'app.App.AssistantAgents': () => agents,
      'app.App.SetChatSettings': () => undefined,
    },
  },
  decorators: [
    (Story) => (
      <div className="max-w-2xl">
        <Story />
      </div>
    ),
  ],
}
export default meta

type Story = StoryObj<typeof ChatSetting>

export const OffByDefault: Story = {
  play: async ({ canvas, canvasElement }) => {
    const sw = await canvas.findByRole('checkbox', { name: 'Turn on Meadow' })
    await expect(sw).not.toBeChecked()
    await expect(canvas.getByTestId('chat-privacy')).toHaveTextContent(
      /conversation.*goes to the assistant's provider.*mead sends nothing itself/
    )
    await expect(await canvas.findByLabelText('Assistant')).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

export const On: Story = {
  parameters: { backend: { 'app.App.ChatSettings': () => ({ enabled: true, agent: 'gemini' }) } },
  play: async ({ canvas, canvasElement }) => {
    await waitFor(async () => expect(await canvas.findByRole('checkbox')).toBeChecked())
    await waitFor(async () => expect(await canvas.findByLabelText('Assistant')).toHaveValue('gemini'))
    await expectNoA11yViolations(canvasElement)
  },
}

export const TurnsOn: Story = {
  play: async ({ canvas }) => {
    const sw = await canvas.findByRole('checkbox', { name: 'Turn on Meadow' })
    await waitFor(() => expect(canvas.getByLabelText('Assistant')).toHaveValue('claude'))
    await userEvent.click(sw)
    await waitFor(() => expect(sw).toBeChecked())
  },
}

export const NoAgents: Story = {
  parameters: { backend: { 'app.App.AssistantAgents': () => [] } },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByTestId('chat-no-agents-setting')).toBeVisible()
    await expect(canvas.getByRole('checkbox')).toBeDisabled()
    await expect(canvas.getByText('claude-agent-acp')).toHaveAttribute(
      'href',
      expect.stringContaining('claude-agent-acp')
    )
    await expectNoA11yViolations(canvasElement)
  },
}

export const FailsToSave: Story = {
  parameters: { backend: { 'app.App.SetChatSettings': fails('settings file is read-only') } },
  play: async ({ canvas, canvasElement }) => {
    const sw = await canvas.findByRole('checkbox', { name: 'Turn on Meadow' })
    await waitFor(() => expect(canvas.getByLabelText('Assistant')).toBeVisible())
    await userEvent.click(sw)
    await expect(await canvas.findByText(/settings file is read-only/)).toBeVisible()
    await expect(sw).not.toBeChecked()
    await expect(chatSettingsErrorSignal.value).toContain('read-only')
    await expectNoA11yViolations(canvasElement)
  },
}
