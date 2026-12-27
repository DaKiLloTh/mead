// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import type { Deprecation } from '../lib/api'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: Record<string, string>) => (o ? `${key} ${Object.values(o).join(' ')}` : key),
    i18n: { resolvedLanguage: 'en' },
  }),
}))

import DeprecationCard, { DeprecationNotice } from './DeprecationCard'

afterEach(cleanup)

const dep = (over: Partial<Deprecation> = {}): Deprecation => ({
  disabled: false,
  reason: 'unmaintained',
  deprecatedOn: '2025-01-02',
  disableOn: '2999-01-02',
  replacement: 'mise',
  replacementIsCask: false,
  ...over,
})

describe('DeprecationCard', () => {
  const card = (d: Deprecation, installed = true) => {
    const onOpenReplacement = vi.fn()
    const onSwitch = vi.fn()
    render(
      <DeprecationCard
        deprecation={d}
        installed={installed}
        onOpenReplacement={onOpenReplacement}
        onSwitch={onSwitch}
      />
    )
    return { onOpenReplacement, onSwitch }
  }

  it('shows the reason, both dates and the replacement', () => {
    card(dep())
    const status = screen.getByRole('status')
    expect(status.textContent).toContain('deprecation.reasonLine deprecation.reason.unmaintained')
    expect(status.textContent).toContain('deprecation.deprecatedOn Jan 2, 2025')
    expect(status.textContent).toContain('deprecation.willDisableOn Jan 2, 2999')
  })

  it('says disabled once it is', () => {
    card(dep({ disabled: true, disableOn: '2026-01-02' }))
    expect(screen.getByRole('status', { name: 'deprecation.titleDisabled' }).textContent).toContain(
      'deprecation.disabledOn Jan 2, 2026'
    )
  })

  it('leaves out what Homebrew did not say', () => {
    card(dep({ reason: '', deprecatedOn: '', disableOn: '', replacement: '' }))
    const status = screen.getByRole('status')
    expect(status.textContent).not.toContain('reasonLine')
    expect(status.textContent).not.toContain('deprecatedOn')
    expect(status.textContent).toContain('deprecation.noReplacement')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('opens and switches to the replacement', () => {
    const { onOpenReplacement, onSwitch } = card(dep())
    fireEvent.click(screen.getByRole('button', { name: 'mise' }))
    fireEvent.click(screen.getByText('deprecation.switchTo mise'))
    expect(onOpenReplacement).toHaveBeenCalledOnce()
    expect(onSwitch).toHaveBeenCalledOnce()
  })

  it('offers to install the replacement when the package is not installed', () => {
    card(dep(), false)
    expect(screen.getByText('deprecation.installReplacement mise')).toBeTruthy()
  })
})

describe('DeprecationNotice', () => {
  const text = () => screen.getByTestId('deprecation-notice').textContent
  it('puts the reason and the replacement on one line', () => {
    render(<DeprecationNotice deprecation={dep({ disableOn: '' })} />)
    expect(text()).toBe('deprecation.noticeDeprecated deprecation.reason.unmaintained deprecation.noticeUse mise')
  })
  it('keeps the date it will be disabled for the tooltip', () => {
    render(<DeprecationNotice deprecation={dep({ replacement: '' })} />)
    expect(text()).not.toContain('willDisableOn')
    expect(screen.getByTestId('deprecation-notice').getAttribute('title')).toContain(
      'deprecation.willDisableOn Jan 2, 2999'
    )
  })
  it('says disabled, and falls back to the status without a reason', () => {
    render(<DeprecationNotice deprecation={dep({ disabled: true, reason: '', replacement: '', disableOn: '' })} />)
    expect(text()).toBe('deprecation.titleDisabled')
  })
})
