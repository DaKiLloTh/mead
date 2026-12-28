import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, userEvent, waitFor } from 'storybook/test'
import ChatSetting from './ChatSetting'
import { fails } from '../../.storybook/mocks/wailsApi'
import { chatSettingsErrorSignal, resetChatForTests } from '../context/AssistantChatSignal'
import { expectNoA11yViolations } from '../test/axe'

const agents = [
  { id: 'claude', name: 'Claude Code', path: '/opt/homebrew/bin/claude-agent-acp', source: '' },
  { id: 'gemini', name: 'Gemini CLI', path: '/opt/homebrew/bin/gemini', source: '' },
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
    await waitFor(async () => expect(await canvas.findByRole('checkbox', { name: 'Turn on Meadow' })).toBeChecked())
    await waitFor(async () => expect(await canvas.findByLabelText('Assistant')).toHaveValue('gemini'))
    // What Meadow sees: on by default, with a line saying what that means, and a switch.
    const screen = await canvas.findByRole('checkbox', { name: 'Show Meadow my screen' })
    await expect(screen).toBeChecked()
    await expect(canvas.getByTestId('screen-context-body')).toHaveTextContent('Nothing off screen is sent')
    await userEvent.click(screen)
    await expect(screen).not.toBeChecked()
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
    await expect(canvas.getByRole('checkbox', { name: 'Turn on Meadow' })).toBeDisabled()
    await expect(canvas.getByText('claude-agent-acp')).toHaveAttribute(
      'href',
      expect.stringContaining('claude-agent-acp')
    )
    await expectNoA11yViolations(canvasElement)
  },
}

const mine = { id: 'custom-mine', name: 'Mine', command: '/opt/homebrew/bin/mine', args: ['--acp'], env: {} }
const withSources = [
  ...agents,
  { id: 'zed-claude-acp', name: 'Claude Agent', path: '/Users/me/Library/Application Support/Zed/x', source: 'zed' },
  { id: 'custom-mine', name: 'Mine', path: '/opt/homebrew/bin/mine', source: 'custom' },
]
const long = {
  ...mine,
  id: 'custom-two',
  name: 'Another assistant with a long name',
  command: '/Users/someone/very/long/path/to/some/agent/program',
}

/** Assistants found in Zed's folder and ones the user added sit in the same picker, with where they came from. */
export const FromZedAndAddedByYou: Story = {
  parameters: {
    backend: {
      'app.App.ChatSettings': () => ({ enabled: true, agent: 'zed-claude-acp' }),
      'app.App.AssistantAgents': () => withSources,
      'app.App.CustomAssistants': () => [mine],
    },
  },
  play: async ({ canvas, canvasElement }) => {
    const select = await canvas.findByLabelText('Assistant')
    await waitFor(() => expect(select).toHaveValue('zed-claude-acp'))
    await expect(canvas.getByRole('option', { name: 'Claude Agent (from Zed)' })).toBeInTheDocument()
    await expect(canvas.getByRole('option', { name: 'Mine (added by you)' })).toBeInTheDocument()
    await expectNoA11yViolations(canvasElement)
  },
}

/** The list of what the user added, with Edit and Remove. */
export const AddedAssistants: Story = {
  parameters: {
    backend: { 'app.App.AssistantAgents': () => withSources, 'app.App.CustomAssistants': () => [mine, long] },
  },
  play: async ({ canvas, canvasElement }) => {
    const list = await canvas.findByTestId('custom-assistants')
    await expect(list).toHaveTextContent('/opt/homebrew/bin/mine')
    await expect(canvas.getByRole('button', { name: 'Edit: Mine' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Remove: Another assistant with a long name' })).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

export const AddOpensTheForm: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Add an assistant' }))
    await expect(await canvas.findByRole('dialog', { name: 'Add an assistant' })).toBeInTheDocument()
    await userEvent.click(await canvas.findByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(canvas.queryByRole('dialog')).toBeNull())
  },
}

export const EditOpensTheForm: Story = {
  parameters: { backend: { 'app.App.AssistantAgents': () => withSources, 'app.App.CustomAssistants': () => [mine] } },
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Edit: Mine' }))
    await expect(await canvas.findByRole('dialog', { name: 'Edit Mine' })).toBeInTheDocument()
    await waitFor(() => expect(canvas.getByLabelText('Program')).toHaveValue('/opt/homebrew/bin/mine'))
  },
}

/** Storybook confirms by itself, so Remove goes straight through. */
export const RemovesOne: Story = {
  parameters: {
    backend: {
      'app.App.AssistantAgents': () => withSources,
      'app.App.CustomAssistants': () => [mine],
      'app.App.RemoveAssistant': () => undefined,
    },
  },
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Remove: Mine' }))
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Remove: Mine' })).toBeVisible())
  },
}

export const RemoveFails: Story = {
  parameters: {
    backend: {
      'app.App.AssistantAgents': () => withSources,
      'app.App.CustomAssistants': () => [mine],
      'app.App.RemoveAssistant': fails('settings file is read-only'),
    },
  },
  play: async ({ canvas, canvasElement }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Remove: Mine' }))
    await expect(await canvas.findByText(/settings file is read-only/)).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

/** Nothing found: install one from Homebrew in a click, or add one. */
export const NoAgentsOffersInstalls: Story = {
  parameters: { backend: { 'app.App.AssistantAgents': () => [], 'app.App.InstallAssistant': () => 'story-job' } },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole('button', { name: 'Install Gemini CLI' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Install OpenCode' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Add an assistant' })).toBeVisible()
    await expect(canvas.getByText(/npm install -g @agentclientprotocol\/claude-agent-acp/)).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

export const InstallsOne: Story = {
  parameters: { backend: { 'app.App.AssistantAgents': () => [], 'app.App.InstallAssistant': () => 'story-job' } },
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Install Gemini CLI' }))
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Install Gemini CLI' })).toBeEnabled())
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

export const HasHouseRules: Story = {
  play: async ({ canvas, canvasElement }) => {
    const rules = await canvas.findByTestId('house-rules')
    await expect(rules).toBeVisible()
    await expect(canvas.getByRole('group', { name: 'House rules' })).toBe(rules)
    await expectNoA11yViolations(canvasElement)
  },
}
