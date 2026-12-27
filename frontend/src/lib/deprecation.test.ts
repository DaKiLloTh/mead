import { describe, expect, it } from 'vitest'
import type { TFunction } from 'i18next'
import type { Deprecation } from './api'
import { dayText, describe as describeDeprecation, isFuture, reasonText } from './deprecation'

const t = ((key: string) => key) as unknown as TFunction
const dep = (over: Partial<Deprecation> = {}): Deprecation => ({
  disabled: false,
  reason: 'unmaintained',
  deprecatedOn: '2025-01-02',
  disableOn: '2026-01-02',
  replacement: '',
  replacementIsCask: false,
  ...over,
})

describe('reasonText', () => {
  it('translates the keywords mead knows', () => {
    expect(reasonText(t, 'repo_archived')).toBe('deprecation.reason.repo_archived')
    expect(reasonText(t, 'fails_gatekeeper_check')).toBe('deprecation.reason.fails_gatekeeper_check')
  })
  it('shows free text as Homebrew wrote it', () => {
    expect(reasonText(t, 'needs end-of-life Qt 5')).toBe('needs end-of-life Qt 5')
  })
  it('spaces out a keyword it does not know', () => {
    expect(reasonText(t, 'brand_new_reason')).toBe('brand new reason')
  })
  it('is empty without a reason', () => {
    expect(reasonText(t, '')).toBe('')
  })
})

describe('dayText', () => {
  it('writes the day in the given language, whatever the time zone', () => {
    expect(dayText('2026-06-05', 'en')).toBe('Jun 5, 2026')
    expect(dayText('2026-06-05', 'de')).toBe('5. Juni 2026')
  })
  it('ignores what is not a date', () => {
    expect(dayText('')).toBe('')
    expect(dayText('soon')).toBe('')
    expect(dayText('2026-13-45')).toBe('')
  })
})

describe('isFuture', () => {
  const now = new Date('2026-12-27T10:00:00Z')
  it('compares days', () => {
    expect(isFuture('2027-01-01', now)).toBe(true)
    expect(isFuture('2026-12-27', now)).toBe(false)
    expect(isFuture('2026-01-01', now)).toBe(false)
    expect(isFuture('', now)).toBe(false)
  })
  it('defaults to today', () => {
    expect(isFuture('2999-01-01')).toBe(true)
  })
})

describe('describe', () => {
  const now = new Date('2026-06-01T00:00:00Z')
  it('marks a coming disable date as scheduled', () => {
    expect(describeDeprecation(dep(), t, 'en', now)).toMatchObject({
      status: 'deprecated',
      reason: 'deprecation.reason.unmaintained',
      deprecatedOn: 'Jan 2, 2025',
      disableOn: 'Jan 2, 2026',
      disableScheduled: false,
    })
    expect(describeDeprecation(dep({ disableOn: '2026-12-01' }), t, 'en', now).disableScheduled).toBe(true)
  })
  it('is not scheduled once disabled', () => {
    expect(describeDeprecation(dep({ disabled: true, disableOn: '2026-12-01' }), t, 'en', now)).toMatchObject({
      status: 'disabled',
      disableScheduled: false,
    })
  })
})
