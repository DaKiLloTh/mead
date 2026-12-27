// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: Record<string, string>) => `${key}|${o?.name}` }),
}))
vi.mock('../lib/api', () => ({
  api: { assistantChat: vi.fn().mockResolvedValue({ state: 'ready', events: [] }), assistantAgents: vi.fn() },
}))

import ChatButton from './ChatButton'
import { chatEnabledSignal, panelOpenSignal, resetChatForTests } from '../context/AssistantChatSignal'

beforeEach(resetChatForTests)
afterEach(cleanup)

it('is not there until the chat is on', () => {
  const v = render(<ChatButton />)
  expect(v.queryByRole('button')).toBeNull()
  act(() => {
    chatEnabledSignal.value = true
  })
  expect(v.getByRole('button', { name: 'assistant.toolbarLabel|Meadow' })).toBeTruthy()
})

it('toggles the panel and says whether it is open', () => {
  chatEnabledSignal.value = true
  const v = render(<ChatButton />)
  const b = v.getByRole('button')
  expect(b.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(b)
  expect(panelOpenSignal.value).toBe(true)
  expect(b.getAttribute('aria-expanded')).toBe('true')
  fireEvent.click(b)
  expect(panelOpenSignal.value).toBe(false)
})
