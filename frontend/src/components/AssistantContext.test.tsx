// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: Record<string, string>) => (o ? `${key}|${Object.values(o).join('|')}` : key),
  }),
}))
const m = vi.hoisted(() => ({
  api: {
    assistantAgents: vi.fn(),
    assistantStart: vi.fn(),
    assistantAsk: vi.fn(),
    assistantCancel: vi.fn(),
    assistantChat: vi.fn(),
  },
}))
vi.mock('../lib/api', () => ({ api: m.api }))

import AssistantPanel from './AssistantPanel'
import AskMeadowButton from './AskMeadowButton'
import {
  attachedSignal,
  chatAgentsSignal,
  chatDraftSignal,
  chatEnabledSignal,
  chatSignal,
  panelOpenSignal,
  resetChatForTests,
} from '../context/AssistantChatSignal'
import {
  resetScreenForTests,
  screenFiltersSignal,
  screenPackageSignal,
  screenSharingSignal,
  screenViewSignal,
} from '../context/ScreenContextSignal'

const claude = { id: 'claude', name: 'Claude Code', path: '/x', source: '' }

beforeEach(() => {
  vi.resetAllMocks()
  resetChatForTests()
  resetScreenForTests()
  localStorage.clear()
  chatEnabledSignal.value = true
  panelOpenSignal.value = true
  chatAgentsSignal.value = [claude]
  chatSignal.value = { seq: 1, state: 'ready', items: [] }
  m.api.assistantAgents.mockResolvedValue([claude])
  m.api.assistantAsk.mockResolvedValue(undefined)
  m.api.assistantChat.mockResolvedValue({ state: 'ready', agent: 'claude', events: [] })
})
afterEach(() => {
  act(() => cleanup())
  document.body.innerHTML = ''
})

const box = (v: ReturnType<typeof render>) => v.getByRole('textbox') as HTMLTextAreaElement

it('shows in plain words what Meadow can see, and follows the screen', async () => {
  const v = render(<AssistantPanel />)
  expect(v.getByTestId('chat-context-text').textContent).toContain('assistant.contextOn')
  expect(v.getByTestId('chat-context-text').textContent).toContain('assistant.ctxView')
  act(() => {
    screenViewSignal.value = 'installed'
    screenPackageSignal.value = { name: 'wget', isCask: false }
    screenFiltersSignal.value = { installed: ['tab: outdated'] }
  })
  await waitFor(() => {
    const text = v.getByTestId('chat-context-text').textContent
    expect(text).toContain('assistant.ctxPackage')
    expect(text).toContain('tab: outdated')
  })
})

it('sends the screen with the message, and a switch turns that off', async () => {
  const v = render(<AssistantPanel />)
  act(() => {
    screenViewSignal.value = 'updates'
  })
  fireEvent.input(box(v), { target: { value: 'what is this' } })
  fireEvent.keyDown(box(v), { key: 'Enter' })
  await waitFor(() => expect(m.api.assistantAsk).toHaveBeenCalledTimes(1))
  expect(m.api.assistantAsk.mock.calls[0][1]).toContain('view: ')

  const toggle = v.getByRole('checkbox', { name: /assistant.contextSwitch/ }) as HTMLInputElement
  fireEvent.click(toggle)
  expect(screenSharingSignal.value).toBe(false)
  expect(localStorage.getItem('meadowScreenContext')).toBe('off')
  expect(v.getByTestId('chat-context-text').textContent).toContain('assistant.contextOff')
  fireEvent.input(box(v), { target: { value: 'and now' } })
  fireEvent.keyDown(box(v), { key: 'Enter' })
  await waitFor(() => expect(m.api.assistantAsk).toHaveBeenCalledTimes(2))
  expect(m.api.assistantAsk.mock.calls[1][1]).toBe('')
})

it('opens with the item and a suggested question when Ask Meadow is used, and sends the item once', async () => {
  const v = render(
    <>
      <AskMeadowButton
        item={{ label: 'the failed job “Upgrade wget”', detail: 'failed job: Upgrade wget' }}
        question="Why did it fail?"
      />
      <AssistantPanel />
    </>
  )
  panelOpenSignal.value = false
  fireEvent.click(v.getByRole('button', { name: /assistant.askAbout/ }))
  expect(panelOpenSignal.value).toBe(true)
  expect(chatDraftSignal.value).toBe('Why did it fail?')
  await waitFor(() => expect(v.getByTestId('chat-attached').textContent).toContain('Upgrade wget'))
  fireEvent.keyDown(box(v), { key: 'Enter' })
  await waitFor(() => expect(m.api.assistantAsk).toHaveBeenCalledTimes(1))
  expect(m.api.assistantAsk.mock.calls[0][1]).toContain(
    'asking about: the failed job “Upgrade wget”\nfailed job: Upgrade wget'
  )
  expect(attachedSignal.value).toBeNull()
})

it('sends the asked-about item even when the screen is not shared, and can drop it', async () => {
  const v = render(<AssistantPanel />)
  act(() => {
    screenSharingSignal.value = false
    attachedSignal.value = { label: 'a doctor warning', detail: 'brew doctor warning: x' }
  })
  fireEvent.input(box(v), { target: { value: 'hm' } })
  fireEvent.keyDown(box(v), { key: 'Enter' })
  await waitFor(() => expect(m.api.assistantAsk).toHaveBeenCalled())
  expect(m.api.assistantAsk.mock.calls[0][1]).toBe('asking about: a doctor warning\nbrew doctor warning: x')

  act(() => {
    attachedSignal.value = { label: 'x', detail: 'y' }
  })
  fireEvent.click(await v.findByText('assistant.attachedRemove'))
  expect(attachedSignal.value).toBeNull()
})

it('has no Ask Meadow button while Meadow is off', () => {
  chatEnabledSignal.value = false
  const v = render(<AskMeadowButton item={{ label: 'x', detail: 'y' }} question="q" />)
  expect(v.queryByRole('button')).toBeNull()
})

it('does nothing to open the panel when Meadow is off', async () => {
  const { askMeadow } = await import('../context/AssistantChatSignal')
  chatEnabledSignal.value = false
  panelOpenSignal.value = false
  askMeadow({ label: 'x', detail: 'y' }, 'q')
  expect(panelOpenSignal.value).toBe(false)
  expect(attachedSignal.value).toBeNull()
})
