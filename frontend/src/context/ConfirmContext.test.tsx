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

  it('sets flags in the title and body in the mono font', async () => {
    const { container } = render(<ConfirmDialog />)
    await act(async () => {
      void confirm({
        title: 'Install ripgrep-all (--build-from-source)?',
        body: 'Runs brew install --HEAD ripgrep-all',
      })
    })
    const flags = [...container.querySelectorAll('code.font-mono')].map((c) => c.textContent)
    expect(flags).toEqual(['--build-from-source', '--HEAD'])
    fireEvent.click(screen.getByText('confirmDialog.cancel'))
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

  it('names the dialog after its title and keeps the backdrop out of the tab order', async () => {
    const { container } = render(<ConfirmDialog />)
    await act(async () => {
      void confirm({ title: 'Sure?' })
    })
    const dialog = container.querySelector('dialog')!
    const title = container.querySelector('#' + dialog.getAttribute('aria-labelledby'))
    expect(title?.textContent).toBe('Sure?')
    const backdrop = dialog.querySelector('.modal-backdrop button')!
    expect(backdrop.getAttribute('tabindex')).toBe('-1')
    expect(backdrop.getAttribute('aria-hidden')).toBe('true')
  })

  it('puts focus back on the control that was focused when it opened', async () => {
    const { container } = render(
      <>
        <button id="opener">go</button>
        <ConfirmDialog />
      </>
    )
    const opener = container.querySelector('#opener') as HTMLElement
    opener.focus()
    await act(async () => {
      void confirm({ title: 'Sure?' })
    })
    fireEvent.click(screen.getByText('confirmDialog.cancel'))
    await vi.waitFor(() => expect(document.activeElement).toBe(opener))
  })
})
