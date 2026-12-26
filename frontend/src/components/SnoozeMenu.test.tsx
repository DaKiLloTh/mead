// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/preact'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

import SnoozeMenu, { menuPosition } from './SnoozeMenu'

afterEach(cleanup)

it('opens below the button, or above it near the bottom of the window, and stays on screen', () => {
  const viewport = { width: 1000, height: 800 }
  expect(menuPosition({ top: 100, bottom: 124, right: 900 }, viewport)).toEqual({ top: 128, left: 772 })
  expect(menuPosition({ top: 740, bottom: 764, right: 900 }, viewport)).toEqual({ top: 624, left: 772 })
  expect(menuPosition({ top: 740, bottom: 764, right: 60 }, viewport).left).toBe(4)
  expect(menuPosition({ top: 100, bottom: 124, right: 2000 }, viewport).left).toBe(868)
  expect(menuPosition({ top: 20, bottom: 790, right: 500 }, viewport).top).toBe(4)
})

it('snoozes for the chosen days and closes', () => {
  const onSnooze = vi.fn()
  const view = render(<SnoozeMenu onSnooze={onSnooze} />)
  expect(view.queryByRole('menu')).toBeNull()
  fireEvent.click(view.getByRole('button'))
  const menu = view.getByRole('menu')
  expect(menu.className).toContain('fixed')
  fireEvent.click(view.getByText('updates.snoozeOneWeek'))
  expect(onSnooze).toHaveBeenCalledWith(7)
  expect(view.queryByRole('menu')).toBeNull()
})

it('closes on a second click, a click outside, Escape and scrolling', () => {
  const view = render(<SnoozeMenu onSnooze={vi.fn()} />)
  const button = view.getByRole('button')
  fireEvent.click(button)
  fireEvent.click(button)
  expect(view.queryByRole('menu')).toBeNull()

  fireEvent.click(button)
  fireEvent.pointerDown(view.getByRole('menu'))
  expect(view.queryByRole('menu')).not.toBeNull()
  fireEvent.pointerDown(document.body)
  expect(view.queryByRole('menu')).toBeNull()

  fireEvent.click(button)
  fireEvent.keyDown(document, { key: 'Enter' })
  expect(view.queryByRole('menu')).not.toBeNull()
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(view.queryByRole('menu')).toBeNull()

  fireEvent.click(button)
  fireEvent.scroll(window)
  expect(view.queryByRole('menu')).toBeNull()
})
