// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock('@wailsio/runtime', () => ({ Browser: { OpenURL: vi.fn() } }))

import IntelNotice, { HOMEBREW_7_POST } from './IntelNotice'

afterEach(cleanup)

describe('IntelNotice', () => {
  it('links the Homebrew 7 announcement', () => {
    render(<IntelNotice onExport={vi.fn()} onDismiss={vi.fn()} />)
    expect(screen.getByText('app.intelNotice.learnMore').getAttribute('href')).toBe(HOMEBREW_7_POST)
  })

  it('offers the export and the dismissal', () => {
    const onExport = vi.fn()
    const onDismiss = vi.fn()
    render(<IntelNotice onExport={onExport} onDismiss={onDismiss} />)
    fireEvent.click(screen.getByRole('button', { name: 'app.intelNotice.exportButton' }))
    fireEvent.click(screen.getByRole('button', { name: 'app.intelNotice.dismiss' }))
    expect(onExport).toHaveBeenCalledTimes(1)
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it('disables the export while it runs', () => {
    render(<IntelNotice exporting onExport={vi.fn()} onDismiss={vi.fn()} />)
    expect((screen.getByRole('button', { name: 'app.intelNotice.exporting' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
