import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import AssistantPanel from './AssistantPanel'
import {
  agentNameSignal,
  chatAgentSignal,
  attachedSignal,
  chatAgentsSignal,
  chatEnabledSignal,
  chatErrorSignal,
  chatSignal,
  panelOpenSignal,
  resetChatForTests,
} from '../context/AssistantChatSignal'
import { reduceAll, type ChatEvent, type ChatState } from '../lib/assistantChat'
import {
  resetScreenForTests,
  screenFiltersSignal,
  screenPackageSignal,
  screenSharingSignal,
  screenViewSignal,
} from '../context/ScreenContextSignal'
import { resetHouseRulesForTests } from '../context/HouseRulesSignal'
import { projectSetupSignal, resetProjectSetupForTests } from '../context/ProjectSetupSignal'
import { fakeProjectPlan, fakeProjectPreview } from '../test/projectFixtures'
import { expectNoA11yViolations } from '../test/axe'

const claude = { id: 'claude', name: 'Claude Code', path: '/opt/homebrew/bin/claude-agent-acp', source: '' }

const ev = (seq: number, e: Omit<ChatEvent, 'seq'>): ChatEvent => ({ seq, ...e })

/** Puts the chat store in the state a story shows. */
function chat(events: ChatEvent[], state: ChatState, opts: { enabled?: boolean; agents?: (typeof claude)[] } = {}) {
  resetChatForTests()
  chatEnabledSignal.value = opts.enabled ?? true
  chatAgentSignal.value = 'claude'
  chatAgentsSignal.value = opts.agents ?? [claude]
  agentNameSignal.value = 'Claude Code'
  panelOpenSignal.value = true
  chatSignal.value = { ...reduceAll(events), state }
}

const meta: Meta<typeof AssistantPanel> = {
  title: 'Components/AssistantPanel',
  component: AssistantPanel,
  parameters: {
    backend: {
      'app.App.AssistantAgents': () => [claude],
      'app.App.AssistantAsk': () => undefined,
      'app.App.AssistantCancel': () => undefined,
      'app.App.AssistantStart': () => undefined,
      'app.App.AssistantChat': () => ({ state: 'ready', agent: 'claude', events: [] }),
    },
  },
  decorators: [
    (Story) => (
      <div className="h-[640px] w-[24rem] flex bg-base-100">
        <Story />
      </div>
    ),
  ],
}
export default meta

type Story = StoryObj<typeof AssistantPanel>

const user = (seq: number, text: string) => ev(seq, { type: 'user', text })
const reply = (seq: number, text: string) => ev(seq, { type: 'message', text })

export const Off: Story = {
  beforeEach: () => chat([], 'off', { enabled: false }),
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByTestId('chat-off')).toBeVisible()
    await expect(canvas.getByLabelText('Message to Meadow')).toBeDisabled()
    await expectNoA11yViolations(canvasElement)
  },
}

export const NoAgents: Story = {
  beforeEach: () => chat([], 'off', { agents: [] }),
  parameters: { backend: { 'app.App.AssistantAgents': () => [] } },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByTestId('chat-no-agents')).toBeVisible()
    await expect(canvas.getByText('claude-agent-acp')).toBeVisible()
    await expect(canvas.getByText('Agents that work with mead')).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

export const Starting: Story = {
  beforeEach: () => chat([ev(1, { type: 'state', state: 'starting' })], 'starting'),
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByText('Starting Claude Code…')).toBeVisible()
    await expect(canvas.getByRole('button', { name: /Send/ })).toBeDisabled()
    await expectNoA11yViolations(canvasElement)
  },
}

export const Empty: Story = {
  beforeEach: () => chat([], 'ready'),
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByText('Ask Meadow')).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'What do I need to work with PDFs?' })).toBeEnabled()
    await expect(canvas.getByRole('button', { name: 'Is anything I have vulnerable?' })).toBeEnabled()
    await expect(canvasElement.querySelectorAll('.pixel-bee')).toHaveLength(1)
    await expect(canvas.getByText(/mead sends nothing itself/)).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

export const StarterSends: Story = {
  beforeEach: () => chat([], 'ready'),
  parameters: { backend: { 'app.App.AssistantAsk': fn() } },
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Is anything I have vulnerable?' }))
    await waitFor(() => expect(chatErrorSignal.value).toBeNull())
  },
}

export const Streaming: Story = {
  beforeEach: () =>
    chat(
      [
        user(1, 'What is wget?'),
        ev(2, { type: 'state', state: 'busy' }),
        reply(
          3,
          'wget is a command line tool that downloads files. Use it like `wget URL`.\n\n- works with http and ftp\n- can resume'
        ),
      ],
      'busy'
    ),
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByText('What is wget?')).toBeVisible()
    await expect(canvas.getByText('wget URL', { selector: 'code' })).toBeVisible()
    await expect(canvas.getAllByRole('listitem')).toHaveLength(2)
    await expect(canvas.getByTestId('chat-busy')).toBeVisible()
    await expect(canvas.getByTestId('chat-live')).toHaveAttribute('aria-live', 'polite')
    await expectNoA11yViolations(canvasElement)
  },
}

export const ToolCalls: Story = {
  beforeEach: () =>
    chat(
      [
        user(1, 'search wget'),
        ev(2, { type: 'thought', text: 'I should use the search tool.' }),
        ev(3, { type: 'tool', tool: { id: 'a', title: 'mead: search wget', status: 'in_progress' } }),
        ev(4, { type: 'tool', tool: { id: 'a', title: 'mead: search wget', status: 'completed' } }),
        ev(5, { type: 'tool', tool: { id: 'b', title: 'mead: install wget', status: 'pending' } }),
        ev(6, { type: 'tool', tool: { id: 'c', title: 'mead: info nope', status: 'failed' } }),
        reply(7, 'Found it.'),
        ev(8, { type: 'done', stopReason: 'end_turn' }),
      ],
      'ready'
    ),
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findAllByTestId('chat-tool')).toHaveLength(3)
    await expect(canvas.getByLabelText('Done')).toBeVisible()
    await expect(canvas.getByLabelText('Waiting')).toBeVisible()
    await expect(canvas.getByLabelText('Failed')).toBeVisible()
    const thought = canvas.getByText('Thinking')
    await expect(canvas.getByText('I should use the search tool.')).not.toBeVisible()
    await userEvent.click(thought)
    await expect(canvas.getByText('I should use the search tool.')).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

export const Plan: Story = {
  beforeEach: () =>
    chat(
      [
        user(1, 'what do I need for PDFs?'),
        ev(2, {
          type: 'plan',
          plan: [
            { content: 'Search for PDF tools', status: 'completed' },
            { content: 'Check what is installed', status: 'in_progress' },
            { content: 'Suggest what to add', status: 'pending' },
          ],
        }),
      ],
      'busy'
    ),
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole('region', { name: 'Plan' })).toBeVisible()
    await expect(canvas.getByLabelText('In progress')).toBeVisible()
    await expect(canvas.getByLabelText('Not started')).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

export const Refused: Story = {
  beforeEach: () =>
    chat(
      [
        user(1, 'delete everything'),
        ev(2, { type: 'permission', decision: 'refused', text: 'Asked to use Run rm -rf /' }),
        ev(3, { type: 'refused', method: 'fs/read_text_file', text: 'Asked to read /etc/hosts' }),
        reply(4, 'I could not do that.'),
        ev(5, { type: 'done', stopReason: 'end_turn' }),
      ],
      'ready'
    ),
  play: async ({ canvas, canvasElement }) => {
    const notices = await canvas.findAllByTestId('chat-notice')
    await expect(notices).toHaveLength(2)
    await expect(notices[0]).toHaveTextContent('Refused: Asked to use Run rm -rf / mead refused this.')
    await expect(canvasElement.querySelector('.pixel-bee')).toHaveAttribute('data-pose', 'idle')
    await expectNoA11yViolations(canvasElement)
  },
}

export const RefusedLast: Story = {
  beforeEach: () =>
    chat(
      [
        user(1, 'read my hosts'),
        ev(2, { type: 'refused', method: 'fs/read_text_file', text: 'Asked to read /etc/hosts' }),
      ],
      'ready'
    ),
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(canvasElement.querySelector('.pixel-bee')).toHaveAttribute('data-pose', 'grumpy'))
  },
}

export const ErrorState: Story = {
  beforeEach: () =>
    chat(
      [
        user(1, 'hello'),
        ev(2, { type: 'error', text: 'The assistant stopped. Please sign in: run claude once in a terminal.' }),
        ev(3, { type: 'state', state: 'off' }),
      ],
      'off'
    ),
  play: async ({ canvas, canvasElement }) => {
    const alert = await canvas.findByRole('alert')
    await expect(alert).toHaveTextContent('Meadow ran into a problem')
    await expect(alert).toHaveTextContent('Please sign in')
    await expect(canvas.getByRole('button', { name: 'Try again' })).toBeVisible()
    await expect(canvasElement.querySelector('.pixel-bee')).toHaveAttribute('data-pose', 'grumpy')
    await expect(canvasElement.querySelectorAll('.bee')).toHaveLength(0)
    await expectNoA11yViolations(canvasElement)
  },
}

export const Busy: Story = {
  beforeEach: () => chat([user(1, 'update everything'), ev(2, { type: 'state', state: 'busy' })], 'busy'),
  parameters: { backend: { 'app.App.AssistantCancel': fn() } },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByTestId('chat-busy')).toBeVisible()
    await expect(canvas.queryByRole('button', { name: /Send/ })).toBeNull()
    await expect(canvasElement.querySelector('.pixel-bee')).toHaveAttribute('data-pose', 'busy')
    await userEvent.click(canvas.getByRole('button', { name: /Stop/ }))
    await expectNoA11yViolations(canvasElement)
  },
}

export const KeyboardSend: Story = {
  beforeEach: () => chat([], 'ready'),
  play: async ({ canvas }) => {
    const box = await canvas.findByLabelText('Message to Meadow')
    await waitFor(() => expect(box).toHaveFocus())
    await userEvent.type(box, 'search wget{Shift>}{Enter}{/Shift}more')
    await expect(box).toHaveValue('search wget\nmore')
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(box).toHaveValue(''))
  },
}

export const EscapeCloses: Story = {
  beforeEach: () => chat([], 'ready'),
  play: async ({ canvas }) => {
    const box = await canvas.findByLabelText('Message to Meadow')
    await userEvent.type(box, '{Escape}')
    await waitFor(() => expect(panelOpenSignal.value).toBe(false))
  },
}

export const LongReply: Story = {
  beforeEach: () =>
    chat(
      [
        user(1, 'explain'),
        reply(
          2,
          `Here is a long answer with a **bold** word and a very long unbroken token ${'x'.repeat(120)}.\n\n1. first\n2. second\n\n\`\`\`\nbrew install wget\n\`\`\``
        ),
      ],
      'ready'
    ),
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByText('brew install wget')).toBeVisible()
    const panel = canvasElement.querySelector('aside')!
    await expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth)
    await expectNoA11yViolations(canvasElement)
  },
}

export const RendersNoHtml: Story = {
  beforeEach: () => chat([reply(1, '<img src=x onerror=alert(1)> and <b>bold</b>')], 'ready'),
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(canvasElement.textContent).toContain('<b>bold</b>'))
    await expect(canvasElement.querySelector('img')).toBeNull()
    await expect(within(canvasElement).queryByRole('link')).toBeNull()
  },
}

const RICH = `## Updates

Three **need attention** (a **bold with * star** too).

| Package | Installed | Latest |
|:--|--:|--:|
| wget | 1.21 | 1.24 |
| node | 20.1 | 22.0 |

1. Back up first
   - run \`brew bundle dump\`
   - keep the file
2. Upgrade with [the guide](https://docs.brew.sh/Manpage#upgrade-options-formulacask-) or http://example.com/x.

Some text between.

3. Then check again.

1999. was a good year. [bad](javascript:alert(1))`

export const RichMarkdown: Story = {
  beforeEach: () => chat([user(1, 'what is outdated'), reply(2, RICH)], 'ready'),
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole('heading', { name: 'Updates' })).toBeVisible()
    await expect(canvas.getByRole('table')).toBeVisible()
    await expect(canvas.getAllByRole('columnheader')).toHaveLength(3)
    await expect(canvas.getByRole('link', { name: 'the guide' })).toHaveAttribute(
      'href',
      'https://docs.brew.sh/Manpage#upgrade-options-formulacask-'
    )
    await expect(canvas.getByText('bold with * star').tagName).toBe('STRONG')
    // The list that a paragraph interrupted carries on at 3, and a year is not a list.
    const lists = canvasElement.querySelectorAll('ol')
    await expect(lists).toHaveLength(2)
    await expect(lists[1].getAttribute('start')).toBe('3')
    await expect(canvas.getByText(/1999\. was a good year/)).toBeVisible()
    // A javascript: address stays text.
    await expect(canvas.queryByRole('link', { name: 'bad' })).toBeNull()
    await expect(canvasElement.querySelectorAll('a')).toHaveLength(2)
    const panel = canvasElement.querySelector('aside')!
    await expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth)
    await expectNoA11yViolations(canvasElement)
  },
}

export const RichMarkdownDark: Story = {
  beforeEach: () => chat([user(1, 'what is outdated'), reply(2, RICH)], 'ready'),
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole('table')).toBeVisible()
    const panel = canvasElement.querySelector('aside')!
    await expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth)
  },
  decorators: [
    (Story) => (
      <div data-theme="dark" className="h-[640px] w-[24rem] flex bg-base-100">
        <Story />
      </div>
    ),
  ],
}

export const SeesTheScreen: Story = {
  beforeEach: () => {
    chat([], 'ready')
    resetScreenForTests()
    screenViewSignal.value = 'installed'
    screenPackageSignal.value = { name: 'wget', isCask: false }
    screenFiltersSignal.value = { installed: ['tab: outdated'] }
  },
  play: async ({ canvas, canvasElement }) => {
    const text = await canvas.findByTestId('chat-context-text')
    await expect(text).toHaveTextContent('Meadow can see: the Installed view, wget selected, tab: outdated')
    await expect(canvas.getByRole('checkbox', { name: 'Share my screen with Meadow' })).toBeChecked()
    await expectNoA11yViolations(canvasElement)
  },
}

export const ScreenSharingOff: Story = {
  beforeEach: () => {
    chat([], 'ready')
    resetScreenForTests()
    screenSharingSignal.value = false
  },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByTestId('chat-context-text')).toHaveTextContent("Meadow can't see your screen")
    await userEvent.click(canvas.getByRole('checkbox', { name: 'Share my screen with Meadow' }))
    await expect(canvas.getByTestId('chat-context-text')).toHaveTextContent('Meadow can see:')
    await expectNoA11yViolations(canvasElement)
  },
}

export const AskedAboutAnItem: Story = {
  beforeEach: () => {
    chat([], 'ready')
    resetScreenForTests()
    attachedSignal.value = { label: 'the failed job \u201cUpgrade wget\u201d', detail: 'failed job: Upgrade wget' }
  },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByTestId('chat-attached')).toHaveTextContent(
      'Asking about the failed job \u201cUpgrade wget\u201d'
    )
    await userEvent.click(canvas.getByRole('button', { name: 'Remove' }))
    await expect(attachedSignal.value).toBeNull()
    await expectNoA11yViolations(canvasElement)
  },
}

/** A project folder was chosen: its card sits above the conversation, and the panel is a drop target. */
export const WithProjectCard: Story = {
  beforeEach: () => {
    chat([], 'ready')
    resetProjectSetupForTests()
    projectSetupSignal.value = {
      state: 'ready',
      path: '/Users/sam/Code/web-app',
      plan: fakeProjectPlan(),
      error: '',
      selected: ['node', 'pnpm'],
      preview: fakeProjectPreview(),
      previewLoading: false,
      previewError: '',
      vulns: {},
      writeBrewfile: false,
      install: 'idle',
    }
  },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole('heading', { name: 'Set up web-app' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Install selected (2)' })).toBeEnabled()
    await expect(canvasElement.querySelector('aside')).toHaveAttribute('data-file-drop-target')
    await expectNoA11yViolations(canvasElement)
  },
}

/** Meadow is off, and the card still works: the scan is local. */
export const ProjectCardWithMeadowOff: Story = {
  beforeEach: () => {
    chat([], 'off', { enabled: false })
    resetProjectSetupForTests()
    projectSetupSignal.value = {
      state: 'choose',
      path: '',
      plan: null,
      error: '',
      selected: [],
      preview: null,
      previewLoading: false,
      previewError: '',
      vulns: {},
      writeBrewfile: false,
      install: 'idle',
    }
  },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole('heading', { name: 'Set up a project' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Choose a folder…' })).toBeEnabled()
    await expect(canvas.getByTestId('chat-off')).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

/** The button under the message box opens the chooser, and the folder it returns is read. */
export const SetUpAProjectButton: Story = {
  beforeEach: () => {
    chat([], 'ready')
    resetProjectSetupForTests()
  },
  play: async ({ canvas, canvasElement }) => {
    await userEvent.click(await canvas.findByRole('button', { name: /Set up a project…/ }))
    await expect(await canvas.findByRole('heading', { name: 'Set up web-app', level: 3 })).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

export const UsingHouseRules: Story = {
  beforeEach: () => {
    chat([], 'ready')
    resetHouseRulesForTests()
  },
  parameters: {
    backend: {
      'app.App.HouseRules': () => ({
        rules: ['Never upgrade postgresql', 'Prefer casks', 'I use pyenv'],
        on: true,
        maxRules: 20,
        maxLength: 200,
      }),
    },
  },
  play: async ({ canvas, canvasElement }) => {
    const note = await canvas.findByTestId('chat-house-rules')
    await expect(note).toHaveTextContent('Using 3 house rules')
    await expect(within(note).getByRole('button', { name: 'Edit house rules' })).toBeEnabled()
    await expectNoA11yViolations(canvasElement)
  },
}

export const HouseRulesOffAreNotMentioned: Story = {
  beforeEach: () => {
    chat([], 'ready')
    resetHouseRulesForTests()
  },
  parameters: {
    backend: {
      'app.App.HouseRules': () => ({ rules: ['Never upgrade postgresql'], on: false, maxRules: 20, maxLength: 200 }),
    },
  },
  play: async ({ canvas }) => {
    await canvas.findByTestId('chat-context')
    await expect(canvas.queryByTestId('chat-house-rules')).toBeNull()
  },
}
