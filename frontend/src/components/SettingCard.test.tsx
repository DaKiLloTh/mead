// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/preact'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

import SettingCard from './SettingCard'

afterEach(cleanup)

it('has a heading, one line of help, and the rest closed until asked for', () => {
  const r = render(
    <SettingCard guide="settings-x" title="Title" help="Help." info={<p>Long.</p>}>
      <input />
    </SettingCard>
  )
  expect(r.getByRole('heading', { level: 2 }).textContent).toBe('Title')
  const more = r.getByRole('button', { name: 'settings.moreInfo: Title' })
  const text = document.getElementById(more.getAttribute('aria-controls')!)!
  expect(more.getAttribute('aria-expanded')).toBe('false')
  expect(text.hidden).toBe(true)
  expect(text.textContent).toBe('Long.')
  fireEvent.click(more)
  expect(more.getAttribute('aria-expanded')).toBe('true')
  expect(text.hidden).toBe(false)
  expect(document.querySelector('[data-guide="settings-x"] input')).not.toBeNull()
})

it('has no button when there is nothing more to say', () => {
  const r = render(<SettingCard guide="settings-x" title="Title" />)
  expect(r.queryByRole('button')).toBeNull()
})
