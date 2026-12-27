// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/preact'
import { signal, type ReadonlySignal } from '@preact/signals'
import { useModalDialog } from './useModalDialog'

afterEach(cleanup)

function Probe({ onClose, open }: { onClose: () => void; open?: ReadonlySignal<boolean> }) {
  const { ref, onCancel } = useModalDialog(onClose, open)
  return (
    <dialog ref={ref} onCancel={onCancel}>
      <button>inside</button>
    </dialog>
  )
}

describe('useModalDialog', () => {
  it('opens a mounted dialog as a modal', () => {
    const { container } = render(<Probe onClose={vi.fn()} />)
    const dialog = container.querySelector('dialog')!
    expect(dialog.open).toBe(true)
  })

  it('asks the owner to close on Escape instead of closing itself', () => {
    const onClose = vi.fn()
    const { container } = render(<Probe onClose={onClose} />)
    const dialog = container.querySelector('dialog')!
    const cancel = new Event('cancel', { cancelable: true })
    fireEvent(dialog, cancel)
    expect(cancel.defaultPrevented).toBe(true)
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('follows the open signal', async () => {
    const open = signal(false)
    const { container } = render(<Probe onClose={vi.fn()} open={open} />)
    const dialog = container.querySelector('dialog')!
    expect(dialog.open).toBe(false)
    open.value = true
    await vi.waitFor(() => expect(dialog.open).toBe(true))
    open.value = false
    await vi.waitFor(() => expect(dialog.open).toBe(false))
  })

  it('puts focus back on the opener when the open signal turns off', async () => {
    const open = signal(false)
    const { container } = render(
      <>
        <button id="opener">open</button>
        <Probe onClose={vi.fn()} open={open} />
      </>
    )
    const opener = container.querySelector('#opener') as HTMLElement
    opener.focus()
    open.value = true
    await vi.waitFor(() => expect(container.querySelector('dialog')!.open).toBe(true))
    ;(container.querySelector('dialog button') as HTMLElement).focus()
    open.value = false
    await vi.waitFor(() => expect(document.activeElement).toBe(opener))
  })

  it('puts focus back on the opener when the dialog unmounts', async () => {
    const shown = signal(false)
    function App() {
      return (
        <>
          <button id="opener">open</button>
          {shown.value && <Probe onClose={vi.fn()} />}
        </>
      )
    }
    const { container } = render(<App />)
    const opener = container.querySelector('#opener') as HTMLElement
    opener.focus()
    shown.value = true
    await vi.waitFor(() => expect(container.querySelector('dialog')?.open).toBe(true))
    ;(container.querySelector('dialog button') as HTMLElement).focus()
    shown.value = false
    await vi.waitFor(() => expect(document.activeElement).toBe(opener))
  })
})
