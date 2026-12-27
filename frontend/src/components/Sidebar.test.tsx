// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/preact'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

import Sidebar from './Sidebar'

afterEach(cleanup)

it('renders every item as a button, marks the current view and selects on click', () => {
  const onSelect = vi.fn()
  render(<Sidebar view="updates" onSelect={onSelect} outdatedCount={3} />)
  const current = screen.getByRole('button', { name: /nav.items.updates/ })
  expect(current.getAttribute('aria-current')).toBe('page')
  expect(screen.getByRole('button', { name: /nav.items.search/ }).getAttribute('aria-current')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /nav.items.settings/ }))
  expect(onSelect).toHaveBeenCalledWith('settings')
  fireEvent.click(screen.getByRole('button', { name: /nav.items.installed/ }))
  expect(onSelect).toHaveBeenCalledWith('installed')
})

it('is a labelled navigation landmark', () => {
  render(<Sidebar view="dashboard" onSelect={vi.fn()} outdatedCount={0} />)
  expect(screen.getByRole('navigation', { name: 'nav.sidebarLabel' })).toBeTruthy()
})
