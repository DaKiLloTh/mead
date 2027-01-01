// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('../components/PackageIcon', () => ({ default: () => null }))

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

describe('confirm with open apps', () => {
  const apps = [
    { cask: 'firefox', name: 'Firefox', path: '/Applications/Firefox.app', bundleId: '' },
    { cask: 'slack', name: 'Slack', path: '/Applications/Slack.app', bundleId: '' },
  ]

  it('lists the apps and offers to quit them first', async () => {
    render(<ConfirmDialog />)
    let result: Promise<{ ok: boolean; checked: boolean[]; quit?: boolean }> | undefined
    await act(async () => {
      result = confirm({ title: 'Upgrade?', apps })
    })
    const list = screen.getByRole('list', { name: 'runningApps.listLabel', hidden: true })
    expect(list.textContent).toContain('Firefox')
    expect(list.textContent).toContain('Slack')
    expect(screen.getAllByText('runningApps.open')).toHaveLength(2)
    expect(screen.queryByText('confirmDialog.confirm')).toBeNull()
    fireEvent.click(screen.getByText('runningApps.quitFirst'))
    await expect(result).resolves.toEqual({ ok: true, checked: [], quit: true })
  })

  it('lets the person say they will quit them themselves', async () => {
    render(<ConfirmDialog />)
    let result: Promise<{ ok: boolean; checked: boolean[]; quit?: boolean }> | undefined
    await act(async () => {
      result = confirm({ title: 'Upgrade?', apps })
    })
    fireEvent.click(screen.getByText('runningApps.quitMyself'))
    await expect(result).resolves.toEqual({ ok: true, checked: [], quit: false })
  })

  it('still cancels, and keeps a required tick in force for both choices', async () => {
    render(<ConfirmDialog />)
    let result: Promise<{ ok: boolean; checked: boolean[]; quit?: boolean }> | undefined
    await act(async () => {
      result = confirm({ title: 'Reset?', apps, checkboxes: [{ label: 'Delete', required: true }] })
    })
    expect(screen.getByText<HTMLButtonElement>('runningApps.quitFirst').disabled).toBe(true)
    expect(screen.getByText<HTMLButtonElement>('runningApps.quitMyself').disabled).toBe(true)
    fireEvent.click(screen.getByText('confirmDialog.cancel'))
    await expect(result).resolves.toEqual({ ok: false, checked: [false] })
  })

  it('shows no list and the usual button when no app is open', async () => {
    render(<ConfirmDialog />)
    await act(async () => {
      void confirm({ title: 'Upgrade?', apps: [], confirmLabel: 'Go' })
    })
    expect(screen.queryByRole('list', { hidden: true })).toBeNull()
    expect(screen.getByText('Go')).toBeTruthy()
    fireEvent.click(screen.getByText('confirmDialog.cancel'))
  })
})
