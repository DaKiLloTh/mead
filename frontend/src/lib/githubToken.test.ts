import { describe, expect, it } from 'vitest'
import { limitMessage, resetTime, savedKey } from './githubToken'

describe('resetTime', () => {
  it('writes the time of day, and nothing for a date it cannot read', () => {
    expect(resetTime('2026-12-28T15:30:00Z', 'en-GB')).toMatch(/^\d{1,2}:30$|^\d{1,2}:30\s?(am|pm)?$/i)
    expect(resetTime('', 'en')).toBe('')
    expect(resetTime('soon', 'en')).toBe('')
  })
})

describe('limitMessage', () => {
  const base = { limit: 5000, remaining: 4321, resets: '2026-12-28T15:30:00Z', authenticated: true }

  it('picks the sentence for a token GitHub accepted, with the numbers set out', () => {
    const m = limitMessage(base, 'en')
    expect(m.key).toBe('settings.githubTokenResultAccepted')
    expect(m.values.limit).toBe('5,000')
    expect(m.values.remaining).toBe('4,321')
    expect(m.values.time).not.toBe('')
  })

  it('uses the anonymous sentence when there was no token', () => {
    expect(limitMessage({ ...base, limit: 60, remaining: 58, authenticated: false }, 'en').key).toBe(
      'settings.githubTokenResultAnonymous'
    )
  })

  it('has a sentence for when GitHub gave no reset time', () => {
    expect(limitMessage({ ...base, resets: '' }, 'en').key).toBe('settings.githubTokenResultAcceptedNoTime')
    expect(limitMessage({ ...base, resets: '', authenticated: false }, 'en').key).toBe(
      'settings.githubTokenResultAnonymousNoTime'
    )
  })

  it('formats numbers for the language', () => {
    expect(limitMessage(base, 'de').values.limit).toBe('5.000')
  })
})

describe('savedKey', () => {
  it('says how the token ends only when that is known', () => {
    expect(savedKey('ab12')).toBe('settings.githubTokenSaved')
    expect(savedKey('')).toBe('settings.githubTokenSavedNoEnd')
  })
})
