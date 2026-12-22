// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}))
const m = vi.hoisted(() => ({ api: { assistantActivity: vi.fn(), clearAssistantActivity: vi.fn() } }))
vi.mock('../lib/api', () => ({ api: m.api }))

import AssistantActivity from './AssistantActivity'

const entries = [
  {
    time: '2026-12-22T10:00:00Z',
    assistant: 'Claude',
    tool: 'package_info',
    asked: '{"name":"wget"}',
    outcome: 'answered',
  },
  { time: '2026-12-22T09:00:00Z', assistant: 'Cursor', tool: 'list_leftovers', asked: '', outcome: 'off' },
  { time: '2026-12-22T08:00:00Z', assistant: 'Cursor', tool: 'search', asked: '', outcome: 'failed' },
]

beforeEach(() => {
  vi.resetAllMocks()
  m.api.assistantActivity.mockResolvedValue(entries)
  m.api.clearAssistantActivity.mockResolvedValue(undefined)
})
afterEach(cleanup)

function open(view: ReturnType<typeof render>) {
  const details = view.container.querySelector('details')!
  details.open = true
  fireEvent(details, new Event('toggle'))
}

it('loads the list only when opened, and shows how each call went', async () => {
  const view = render(<AssistantActivity />)
  expect(m.api.assistantActivity).not.toHaveBeenCalled()
  open(view)
  await view.findByText('package_info')
  expect(view.getByText('{"name":"wget"}')).toBeTruthy()
  expect(view.getByText('settings.assistantsActivityOff')).toBeTruthy()
  expect(view.getByText('settings.assistantsActivityFailed')).toBeTruthy()
})

it('clears the list', async () => {
  const view = render(<AssistantActivity />)
  open(view)
  fireEvent.click(await view.findByText('settings.assistantsActivityClear'))
  await view.findByText('settings.assistantsActivityEmpty')
  expect(m.api.clearAssistantActivity).toHaveBeenCalled()
  expect(view.queryByText('package_info')).toBeNull()
})

it('shows what went wrong', async () => {
  m.api.assistantActivity.mockRejectedValue(new Error('no such file'))
  const view = render(<AssistantActivity />)
  open(view)
  await waitFor(() => expect(view.getByText('Error: no such file')).toBeTruthy())
  m.api.assistantActivity.mockResolvedValue(entries)
  m.api.clearAssistantActivity.mockRejectedValue(new Error('read-only'))
  open(view)
  fireEvent.click(await view.findByText('settings.assistantsActivityClear'))
  await waitFor(() => expect(view.getByText('Error: read-only')).toBeTruthy())
})
