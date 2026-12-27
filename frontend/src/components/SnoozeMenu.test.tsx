// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/preact'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

import SnoozeMenu, { menuPosition } from './SnoozeMenu'

afterEach(cleanup)

it('opens below the button, or above it near the bottom of the window, and stays on screen', () => {
  const viewport = { width: 1000, height: 800 }
  const size = { width: 128, height: 112 }
  expect(menuPosition({ top: 100, bottom: 124, right: 900 }, viewport, size)).toEqual({ top: 128, left: 772 })
  expect(menuPosition({ top: 740, bottom: 764, right: 900 }, viewport, size)).toEqual({ top: 624, left: 772 })
  expect(menuPosition({ top: 740, bottom: 764, right: 60 }, viewport, size).left).toBe(4)
  expect(menuPosition({ top: 100, bottom: 124, right: 2000 }, viewport, size).left).toBe(868)
  expect(menuPosition({ top: 20, bottom: 790, right: 500 }, viewport, size).top).toBe(4)
})

it('lines a larger menu up with the right edge of the button', () => {
  const viewport = { width: 1000, height: 800 }
  expect(menuPosition({ top: 100, bottom: 124, right: 900 }, viewport, { width: 160, height: 140 }).left).toBe(740)
})

it('focuses the first option on open, moves with the arrow keys and returns focus on Escape', () => {
  const view = render(<SnoozeMenu onSnooze={vi.fn()} />)
  const button = view.getByRole('button')
  button.focus()
  fireEvent.click(button)
  const items = view.getAllByRole('menuitem')
  expect(items.every((i) => i.tagName === 'BUTTON')).toBe(true)
  expect(document.activeElement).toBe(items[0])
  fireEvent.keyDown(items[0], { key: 'ArrowDown' })
  expect(document.activeElement).toBe(items[1])
  fireEvent.keyDown(items[1], { key: 'End' })
  expect(document.activeElement).toBe(items[2])
  fireEvent.keyDown(items[2], { key: 'ArrowDown' })
  expect(document.activeElement).toBe(items[0])
  fireEvent.keyDown(items[0], { key: 'ArrowUp' })
  expect(document.activeElement).toBe(items[2])
  fireEvent.keyDown(items[2], { key: 'Escape' })
  expect(view.queryByRole('menu')).toBeNull()
  expect(document.activeElement).toBe(button)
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

it('closes on a second click, a click outside, Escape and a scroll that moves the button', () => {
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
  expect(view.queryByRole('menu')).not.toBeNull()
  const moved = vi.spyOn(button, 'getBoundingClientRect').mockReturnValue({ top: 500 } as DOMRect)
  fireEvent.scroll(window)
  expect(view.queryByRole('menu')).toBeNull()
  moved.mockRestore()
})

it('stays open on resize and moves with its button', () => {
  const view = render(<SnoozeMenu onSnooze={vi.fn()} />)
  const button = view.getByRole('button')
  fireEvent.click(button)
  vi.spyOn(button, 'getBoundingClientRect').mockReturnValue({ top: 300, bottom: 324, right: 400 } as DOMRect)
  fireEvent(window, new Event('resize'))
  const menu = view.getByRole('menu')
  expect(menu.style.top).toBe('328px')
})
