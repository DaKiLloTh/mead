// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/preact'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

import SettingsSearch from './SettingsSearch'

afterEach(cleanup)

function open(onChoose = vi.fn()) {
  const r = render(<SettingsSearch present={() => true} onChoose={onChoose} />)
  const box = r.getByRole('combobox') as HTMLInputElement
  // The keys themselves are the words here, so this matches by them.
  const type = (value: string) => fireEvent.input(box, { target: { value } })
  const options = () => r.queryAllByRole('option')
  return { r, box, type, options, onChoose }
}

it('lists matches and chooses with the arrows and Enter', () => {
  const { box, type, options, onChoose } = open()
  type('mirror')
  expect(box.getAttribute('aria-expanded')).toBe('true')
  type('settings.')
  expect(options().length).toBeGreaterThan(2)
  fireEvent.keyDown(box, { key: 'ArrowDown' })
  expect(options()[1].getAttribute('aria-selected')).toBe('true')
  expect(box.getAttribute('aria-activedescendant')).toBe(options()[1].id)
  fireEvent.keyDown(box, { key: 'ArrowUp' })
  fireEvent.keyDown(box, { key: 'ArrowUp' })
  expect(options().at(-1)!.getAttribute('aria-selected')).toBe('true')
  fireEvent.keyDown(box, { key: 'Enter' })
  expect(onChoose).toHaveBeenCalledOnce()
  expect(box.value).toBe('')
})

it('chooses with a click, and closes on Escape and when the focus leaves', () => {
  const { r, box, type, options, onChoose } = open()
  type('mirrorTitle')
  fireEvent.mouseDown(options()[0])
  fireEvent.click(options()[0])
  expect(onChoose).toHaveBeenCalledWith('settings-mirrors')
  type('mirrorTitle')
  fireEvent.keyDown(box, { key: 'Escape' })
  expect(box.value).toBe('')
  type('mirrorTitle')
  fireEvent.focusOut(box)
  expect(options()).toHaveLength(0)
  fireEvent.keyDown(box, { key: 'ArrowDown' })
  expect(options()).toHaveLength(1)
  expect(r.getByRole('status').textContent).toBe('settings.searchCount')
})

it('says when nothing matches, and Enter then does nothing', () => {
  const { r, box, type, onChoose } = open()
  type('zzzz')
  fireEvent.keyDown(box, { key: 'ArrowDown' })
  fireEvent.keyDown(box, { key: 'Enter' })
  expect(r.getByRole('status').textContent).toBe('settings.searchNone')
  expect(onChoose).not.toHaveBeenCalled()
})
