// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

import { confirm, ConfirmDialog } from './ConfirmContext'

afterEach(cleanup)

describe('confirm', () => {
  it('opens the dialog and resolves with the choice and checkbox states', async () => {
    render(<ConfirmDialog />)
    let result: Promise<{ ok: boolean; checked: boolean[] }> | undefined
    await act(async () => {
      result = confirm({
        title: 'Remove it?',
        confirmLabel: 'Remove',
        checkboxes: [{ label: 'Also data' }, { label: 'Snapshot', defaultChecked: true }],
      })
    })
    expect(screen.getByText('Remove it?')).toBeTruthy()

    fireEvent.click(screen.getByLabelText('Also data'))
    fireEvent.click(screen.getByText('Remove'))

    await expect(result).resolves.toEqual({ ok: true, checked: [true, true] })
    expect(screen.queryByText('Remove it?')).toBeNull()
  })

  it('waits for a required tick before it can be confirmed', async () => {
    render(<ConfirmDialog />)
    await act(async () => {
      void confirm({ title: 'Reset?', confirmLabel: 'Reset', checkboxes: [{ label: 'Delete', required: true }] })
    })
    const button = screen.getByText<HTMLButtonElement>('Reset')
    expect(button.disabled).toBe(true)
    await act(async () => void fireEvent.click(screen.getByLabelText('Delete')))
    expect(button.disabled).toBe(false)
    fireEvent.click(button)
  })

  it('resolves not ok on cancel', async () => {
    render(<ConfirmDialog />)
    let result: Promise<{ ok: boolean; checked: boolean[] }> | undefined
    await act(async () => {
      result = confirm({ title: 'Sure?' })
    })
    fireEvent.click(screen.getByText('confirmDialog.cancel'))
    await expect(result).resolves.toEqual({ ok: false, checked: [] })
  })

  it('opens as a modal and cancels on Escape', async () => {
    const { container } = render(<ConfirmDialog />)
    const dialog = container.querySelector('dialog')!
    expect(dialog.open).toBe(false)
    let result: Promise<{ ok: boolean; checked: boolean[] }> | undefined
    await act(async () => {
      result = confirm({ title: 'Sure?' })
    })
    await vi.waitFor(() => expect(dialog.open).toBe(true))
    fireEvent(dialog, new Event('cancel', { cancelable: true }))
    await expect(result).resolves.toEqual({ ok: false, checked: [] })
    await vi.waitFor(() => expect(dialog.open).toBe(false))
  })
})
