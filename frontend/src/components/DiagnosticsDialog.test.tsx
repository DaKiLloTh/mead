// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
const m = vi.hoisted(() => ({ diagnostics: vi.fn(), copyText: vi.fn() }))
vi.mock('../lib/api', () => ({
  api: { diagnostics: (id: string) => m.diagnostics(id), copyText: (t: string) => m.copyText(t) },
}))
vi.mock('@wailsio/runtime', () => ({ Browser: { OpenURL: vi.fn() } }))

import DiagnosticsDialog from './DiagnosticsDialog'
import CopyDiagnosticsButton from './CopyDiagnosticsButton'
import { Browser } from '@wailsio/runtime'

const report = {
  text: 'Made by mead\nHOMEBREW_CACHE: ~/Library/Caches',
  issueUrl: 'https://github.com/Homebrew/brew/issues/new/choose',
}

beforeEach(() => {
  m.diagnostics.mockReset()
  m.copyText.mockReset()
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '')
  }
})
afterEach(cleanup)

describe('DiagnosticsDialog', () => {
  it('shows what it gathered before anything is copied', async () => {
    m.diagnostics.mockResolvedValue(report)
    render(<DiagnosticsDialog onClose={() => {}} />)
    expect(screen.getByText('diagnostics.gathering')).toBeTruthy()
    const box = await screen.findByTestId('diagnostics-text')
    expect(box.textContent).toBe(report.text)
    expect(m.diagnostics).toHaveBeenCalledExactlyOnceWith('')
    expect(m.copyText).not.toHaveBeenCalled()
    expect(screen.getByText('diagnostics.nothingSent')).toBeTruthy()
  })

  it('asks for a failed job by its id', async () => {
    m.diagnostics.mockResolvedValue(report)
    render(<DiagnosticsDialog jobId="j7" onClose={() => {}} />)
    await screen.findByTestId('diagnostics-text')
    expect(m.diagnostics).toHaveBeenCalledWith('j7')
  })

  it('copies exactly the text that is shown', async () => {
    m.diagnostics.mockResolvedValue(report)
    m.copyText.mockResolvedValue(true)
    render(<DiagnosticsDialog onClose={() => {}} />)
    await screen.findByTestId('diagnostics-text')
    fireEvent.click(screen.getByRole('button', { name: /diagnostics.copy/ }))
    await screen.findByText('diagnostics.copied')
    expect(m.copyText).toHaveBeenCalledExactlyOnceWith(report.text)
  })

  it('says so when the clipboard refused', async () => {
    m.diagnostics.mockResolvedValue(report)
    m.copyText.mockResolvedValue(false)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: () => Promise.reject(new Error('denied')) },
      configurable: true,
    })
    render(<DiagnosticsDialog onClose={() => {}} />)
    await screen.findByTestId('diagnostics-text')
    fireEvent.click(screen.getByRole('button', { name: /diagnostics.copy/ }))
    expect((await screen.findByRole('alert')).textContent).toBe('diagnostics.copyFailed')
  })

  it('only opens Homebrew issue form: it is a link to the form and sends nothing', async () => {
    m.diagnostics.mockResolvedValue(report)
    render(<DiagnosticsDialog onClose={() => {}} />)
    await screen.findByTestId('diagnostics-text')
    const link = screen.getByRole('link', { name: 'diagnostics.openIssueLabel' })
    expect(link.getAttribute('href')).toBe(report.issueUrl)
    fireEvent.click(link)
    expect(Browser.OpenURL).toHaveBeenCalledExactlyOnceWith(report.issueUrl)
    expect(m.copyText).not.toHaveBeenCalled()
  })

  it('has the issue link and a disabled Copy while loading, and an error when gathering fails', async () => {
    m.diagnostics.mockRejectedValue('mead no longer has that job')
    render(<DiagnosticsDialog jobId="x" onClose={() => {}} />)
    expect((await screen.findByRole('alert')).textContent).toContain('no longer has that job')
    expect((screen.getByRole('button', { name: /diagnostics.copy/ }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByRole('link', { name: 'diagnostics.openIssueLabel' }).getAttribute('href')).toContain(
      'Homebrew/brew/issues/new/choose'
    )
  })

  it('closes from the button and on Escape', async () => {
    m.diagnostics.mockResolvedValue(report)
    const onClose = vi.fn()
    const { container } = render(<DiagnosticsDialog onClose={onClose} />)
    await screen.findByTestId('diagnostics-text')
    fireEvent.click(screen.getByRole('button', { name: 'common.close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent(container.querySelector('dialog')!, new Event('cancel', { cancelable: true }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})

describe('CopyDiagnosticsButton', () => {
  it('opens the preview and closes it again', async () => {
    m.diagnostics.mockResolvedValue(report)
    render(<CopyDiagnosticsButton jobId="j1" />)
    expect(screen.queryByTestId('diagnostics-text')).toBeNull()
    expect(m.diagnostics).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'diagnostics.button' }))
    await screen.findByTestId('diagnostics-text')
    expect(m.diagnostics).toHaveBeenCalledWith('j1')
    fireEvent.click(screen.getByRole('button', { name: 'common.close' }))
    await waitFor(() => expect(screen.queryByTestId('diagnostics-text')).toBeNull())
  })
})
