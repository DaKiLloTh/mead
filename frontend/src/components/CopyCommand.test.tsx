// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: Record<string, string>) => (o?.label ? `${key} ${o.label}` : key) }),
}))
const { copyText } = vi.hoisted(() => ({ copyText: vi.fn() }))
vi.mock('../lib/api', () => ({ api: { copyText } }))

import CopyCommand from './CopyCommand'

beforeEach(() => vi.resetAllMocks())
afterEach(cleanup)

const copy = () => fireEvent.click(screen.getByRole('button', { name: 'setup.copyLabel The line' }))

it('shows the label and the text, and copies the text through the app', async () => {
  copyText.mockResolvedValue(true)
  render(<CopyCommand label="The line" text="eval $(brew shellenv)" />)
  expect(screen.getByText('The line')).toBeTruthy()
  expect(screen.getByText('eval $(brew shellenv)')).toBeTruthy()
  copy()
  await waitFor(() => expect(screen.getByText('setup.copied')).toBeTruthy())
  expect(copyText).toHaveBeenCalledWith('eval $(brew shellenv)')
})

it('falls back to the browser clipboard when the app cannot copy', async () => {
  copyText.mockResolvedValue(false)
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  render(<CopyCommand label="The line" text="x" />)
  copy()
  await waitFor(() => expect(writeText).toHaveBeenCalledWith('x'))
  await waitFor(() => expect(screen.getByText('setup.copied')).toBeTruthy())
})

it('does not say copied when nothing could copy', async () => {
  copyText.mockRejectedValue(new Error('no'))
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: vi.fn().mockRejectedValue(new Error('no')) },
    configurable: true,
  })
  render(<CopyCommand label="The line" text="x" />)
  copy()
  await waitFor(() => expect(copyText).toHaveBeenCalled())
  await Promise.resolve()
  expect(screen.getByText('setup.copy')).toBeTruthy()
})

it('copies when there is no clipboard at all without throwing', async () => {
  copyText.mockResolvedValue(false)
  Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
  render(<CopyCommand label="The line" text="x" />)
  copy()
  await waitFor(() => expect(copyText).toHaveBeenCalled())
  expect(screen.getByText('setup.copy')).toBeTruthy()
})
