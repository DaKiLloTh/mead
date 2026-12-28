// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { defaultValue?: string }) =>
      key === 'doctor.explain.check_known' ? 'Known explanation' : (opts?.defaultValue ?? key),
  }),
}))

import DoctorWarnings from './DoctorWarnings'
import { attachedSignal, chatDraftSignal, chatEnabledSignal, resetChatForTests } from '../context/AssistantChatSignal'

afterEach(cleanup)

const known = { text: 'Broken symlinks were found:\n  /x', check: 'check_known', fix: { kind: 'cleanup', names: [] } }
const unknown = { text: 'Something new.', check: '', fix: undefined }

describe('DoctorWarnings', () => {
  it('shows the explanation and Homebrew text for a known check', () => {
    render(<DoctorWarnings warnings={[known]} busy={false} onFix={() => {}} />)
    expect(screen.getByText('Known explanation')).toBeTruthy()
    expect(screen.getByText(/Broken symlinks were found/)).toBeTruthy()
  })

  it('falls back to Homebrew text when it has no explanation, and offers no fix', () => {
    render(<DoctorWarnings warnings={[unknown]} busy={false} onFix={() => {}} />)
    expect(screen.getByText('doctor.noExplanation')).toBeTruthy()
    expect(screen.getByText('Something new.')).toBeTruthy()
    expect(screen.queryByText('doctor.fix')).toBeNull()
  })

  it('calls onFix for the warning whose button was pressed, unless busy', () => {
    const onFix = vi.fn()
    const { rerender } = render(<DoctorWarnings warnings={[unknown, known]} busy={false} onFix={onFix} />)
    fireEvent.click(screen.getByText('doctor.fix'))
    expect(onFix).toHaveBeenCalledWith(known)
    rerender(<DoctorWarnings warnings={[known]} busy={true} onFix={onFix} />)
    expect((screen.getByText('doctor.fix') as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('DoctorWarnings count', () => {
  it('passes the number of warnings so the heading can pluralise', async () => {
    const i18n = (await import('i18next')).default
    const en = (await import('../i18n/locales/en/translation.json')).default
    const ru = (await import('../i18n/locales/ru/translation.json')).default
    const fresh = i18n.createInstance()
    await fresh.init({ lng: 'en', resources: { en: { translation: en }, ru: { translation: ru } } })
    expect(fresh.t('doctor.warnings', { count: 1 })).toBe('Homebrew found 1 problem')
    expect(fresh.t('doctor.warnings', { count: 2 })).toBe('Homebrew found 2 problems')
    expect(fresh.t('doctor.warnings', { count: 5, lng: 'ru' })).toBe('Homebrew нашёл 5 проблем')
  })

  it('offers Ask Meadow on a warning only while Meadow is on, with the warning attached', () => {
    resetChatForTests()
    render(<DoctorWarnings warnings={[known]} busy={false} onFix={() => {}} />)
    expect(screen.queryByRole('button', { name: /assistant.ask/ })).toBeNull()
    cleanup()
    chatEnabledSignal.value = true
    render(<DoctorWarnings warnings={[known]} busy={false} onFix={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /assistant.ask/ }))
    expect(chatDraftSignal.value).toBe('assistant.askDoctor')
    expect(attachedSignal.value?.detail).toContain('Broken symlinks were found')
    resetChatForTests()
  })
})
