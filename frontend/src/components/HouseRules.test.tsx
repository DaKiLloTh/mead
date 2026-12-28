// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: Record<string, unknown>) => (o ? `${key}|${Object.values(o).join(',')}` : key),
  }),
}))
const m = vi.hoisted(() => ({ api: { houseRules: vi.fn(), setHouseRules: vi.fn() } }))
vi.mock('../lib/api', () => ({ api: m.api }))

import HouseRules from './HouseRules'
import { houseRulesFocusSignal, resetHouseRulesForTests, showHouseRules } from '../context/HouseRulesSignal'

const state = (rules: string[], on = true) => ({ rules, on, maxRules: 20, maxLength: 200 })
/** The Go side: whatever list it is given comes back. */
function echo() {
  m.api.setHouseRules.mockImplementation(async (rules: string[], on: boolean) => state(rules, on))
}

beforeEach(() => {
  vi.resetAllMocks()
  resetHouseRulesForTests()
  m.api.houseRules.mockResolvedValue(state([]))
  echo()
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(cleanup)

it('starts empty, never pre-filled, and says where the rules go', async () => {
  const r = render(<HouseRules />)
  await r.findByTestId('house-rules-empty')
  expect(r.queryAllByTestId('house-rule')).toHaveLength(0)
  expect(r.getByTestId('house-rules-privacy').textContent).toBe('settings.houseRulesPrivacy')
  expect((r.getByLabelText(/houseRulesLabel/) as HTMLInputElement).value).toBe('')
  expect(r.getByTestId('house-rules-hint')).toBeTruthy()
})

it('adds a typed rule, trimmed, and clears the box', async () => {
  const r = render(<HouseRules />)
  const input = (await r.findByLabelText(/houseRulesLabel/)) as HTMLInputElement
  fireEvent.input(input, { target: { value: '  I use pyenv  ' } })
  fireEvent.click(r.getByRole('button', { name: /houseRulesAdd/ }))
  await waitFor(() => expect(r.getAllByTestId('house-rule')).toHaveLength(1))
  expect(m.api.setHouseRules).toHaveBeenCalledWith(['I use pyenv'], true)
  expect(input.value).toBe('')
})

it('does not add an empty rule', async () => {
  const r = render(<HouseRules />)
  await r.findByLabelText(/houseRulesLabel/)
  expect((r.getByRole('button', { name: /houseRulesAdd/ }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.input(r.getByLabelText(/houseRulesLabel/), { target: { value: '   ' } })
  expect((r.getByRole('button', { name: /houseRulesAdd/ }) as HTMLButtonElement).disabled).toBe(true)
  expect(m.api.setHouseRules).not.toHaveBeenCalled()
})

it('adds a suggestion with one click and stops offering it', async () => {
  const r = render(<HouseRules />)
  const box = await r.findByTestId('house-rules-suggestions')
  expect(box.querySelectorAll('button')).toHaveLength(4)
  fireEvent.click(box.querySelectorAll('button')[1])
  await waitFor(() => expect(r.getAllByTestId('house-rule')).toHaveLength(1))
  expect(m.api.setHouseRules).toHaveBeenCalledWith(['settings.houseRulesSuggestion2'], true)
  expect(r.getByTestId('house-rules-suggestions').querySelectorAll('button')).toHaveLength(3)
})

it('edits a rule in place, and Escape leaves it alone', async () => {
  m.api.houseRules.mockResolvedValue(state(['one', 'two']))
  const r = render(<HouseRules />)
  await r.findAllByTestId('house-rule')
  fireEvent.click(r.getByRole('button', { name: /houseRulesEdit: two/ }))
  const box = (await r.findByLabelText('settings.houseRulesEdit')) as HTMLInputElement
  expect(box.value).toBe('two')
  fireEvent.keyDown(box, { key: 'Escape' })
  await waitFor(() => expect(r.queryByLabelText('settings.houseRulesEdit')).toBeNull())
  expect(m.api.setHouseRules).not.toHaveBeenCalled()

  fireEvent.click(r.getByRole('button', { name: /houseRulesEdit: two/ }))
  const again = (await r.findByLabelText('settings.houseRulesEdit')) as HTMLInputElement
  fireEvent.input(again, { target: { value: 'two, changed' } })
  fireEvent.submit(again.closest('form')!)
  await waitFor(() => expect(m.api.setHouseRules).toHaveBeenCalledWith(['one', 'two, changed'], true))
  await waitFor(() => expect(r.queryByLabelText('settings.houseRulesEdit')).toBeNull())
})

it('deletes a rule', async () => {
  m.api.houseRules.mockResolvedValue(state(['one', 'two']))
  const r = render(<HouseRules />)
  await r.findAllByTestId('house-rule')
  fireEvent.click(r.getByRole('button', { name: /houseRulesDelete: one/ }))
  await waitFor(() => expect(m.api.setHouseRules).toHaveBeenCalledWith(['two'], true))
  await waitFor(() => expect(r.getAllByTestId('house-rule')).toHaveLength(1))
})

it('turns the rules off without losing them', async () => {
  m.api.houseRules.mockResolvedValue(state(['one']))
  const r = render(<HouseRules />)
  await r.findAllByTestId('house-rule')
  fireEvent.click(r.getByRole('checkbox'))
  await waitFor(() => expect(m.api.setHouseRules).toHaveBeenCalledWith(['one'], false))
  await waitFor(() => expect((r.getByRole('checkbox') as HTMLInputElement).checked).toBe(false))
  expect(r.getAllByTestId('house-rule')).toHaveLength(1)
})

it('stops at the most rules there can be', async () => {
  m.api.houseRules.mockResolvedValue(state(Array.from({ length: 20 }, (_, i) => `rule ${i}`)))
  const r = render(<HouseRules />)
  await r.findByTestId('house-rules-full')
  expect(r.queryByLabelText(/houseRulesLabel/)).toBeNull()
  expect(r.queryByTestId('house-rules-suggestions')).toBeNull()
  expect(r.getByTestId('house-rules-count').textContent).toContain('20,20')
})

it('limits the length of a rule and counts characters', async () => {
  const r = render(<HouseRules />)
  const input = (await r.findByLabelText(/houseRulesLabel/)) as HTMLInputElement
  expect(input.maxLength).toBe(200)
  fireEvent.input(input, { target: { value: 'héllo' } })
  expect(r.getByText(/houseRulesChars/).textContent).toBe('settings.houseRulesChars|5,200')
})

it('shows why a save was refused and keeps the text typed', async () => {
  m.api.setHouseRules.mockRejectedValue('"x" is already a rule')
  const r = render(<HouseRules />)
  const input = (await r.findByLabelText(/houseRulesLabel/)) as HTMLInputElement
  fireEvent.input(input, { target: { value: 'x' } })
  fireEvent.click(r.getByRole('button', { name: /houseRulesAdd/ }))
  await r.findByText(/already a rule/)
  expect(input.value).toBe('x')
})

it('brings itself into view when the chat asks', async () => {
  const r = render(<HouseRules />)
  await r.findByTestId('house-rules-empty')
  showHouseRules()
  await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalled())
  expect(document.activeElement).toBe(r.getByTestId('house-rules'))
  expect(houseRulesFocusSignal.value).toBe(1)
})

it('leaves what is typed in the box alone when a suggestion is added', async () => {
  const r = render(<HouseRules />)
  const input = (await r.findByLabelText(/houseRulesLabel/)) as HTMLInputElement
  fireEvent.input(input, { target: { value: 'half typed' } })
  fireEvent.click(r.getByTestId('house-rules-suggestions').querySelectorAll('button')[0])
  await waitFor(() => expect(r.getAllByTestId('house-rule')).toHaveLength(1))
  expect(input.value).toBe('half typed')
})
