import type { TFunction } from 'i18next'
import type { Deprecation } from './api'

/** Homebrew's reason keywords that mead words in every language. */
const KNOWN_REASONS = new Set([
  'unmaintained',
  'repo_archived',
  'repo_removed',
  'unsupported',
  'deprecated_upstream',
  'versioned_formula',
  'does_not_build',
  'checksum_mismatch',
  'no_license',
  'discontinued',
  'no_longer_meets_criteria',
  'no_longer_available',
  'unreachable',
  'moved_to_mas',
  'fails_gatekeeper_check',
])

/**
 * Homebrew's reason as plain words. A keyword mead knows is translated. Free
 * text, which Homebrew writes in English, is shown as it is, and an unknown
 * keyword has its underscores turned into spaces.
 */
export function reasonText(t: TFunction, reason: string): string {
  if (!reason) return ''
  if (KNOWN_REASONS.has(reason)) return t(`deprecation.reason.${reason}`)
  return reason.includes(' ') ? reason : reason.replace(/_/g, ' ')
}

/** "2026-06-05" as a date in the user's language, or '' when it isn't one. */
export function dayText(iso: string, locale?: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(iso)) return ''
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })
}

/** Whether a YYYY-MM-DD day is after today. */
export function isFuture(iso: string, now: Date = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}/.test(iso)) return false
  return iso.slice(0, 10) > now.toISOString().slice(0, 10)
}

export interface DeprecationLine {
  status: 'deprecated' | 'disabled'
  /** Homebrew's reason in words, or ''. */
  reason: string
  /** When it was deprecated, or ''. */
  deprecatedOn: string
  /** The day it is or will be disabled, or ''. */
  disableOn: string
  /** True when the disable day hasn't come yet. */
  disableScheduled: boolean
}

/** What to say about a deprecation: its status, the reason in words and the dates. */
export function describe(d: Deprecation, t: TFunction, locale?: string, now?: Date): DeprecationLine {
  return {
    status: d.disabled ? 'disabled' : 'deprecated',
    reason: reasonText(t, d.reason),
    deprecatedOn: dayText(d.deprecatedOn, locale),
    disableOn: dayText(d.disableOn, locale),
    disableScheduled: !d.disabled && isFuture(d.disableOn, now),
  }
}
