import type { GitHubLimit } from './api'

/** "10:05" or "10:05 AM": when GitHub's count starts again, or '' when it didn't say. */
export function resetTime(iso: string, locale?: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
}

/** The key and values for the sentence that says what a Test token call found. */
export function limitMessage(l: GitHubLimit, locale?: string) {
  const nf = new Intl.NumberFormat(locale)
  const time = resetTime(l.resets, locale)
  const kind = l.authenticated ? 'Accepted' : 'Anonymous'
  return {
    key: `settings.githubTokenResult${kind}${time ? '' : 'NoTime'}`,
    values: { limit: nf.format(l.limit), remaining: nf.format(l.remaining), time },
  }
}

/** A saved token is shown as "ends in abcd", or without that when the end isn't known. */
export function savedKey(last4: string): string {
  return last4 ? 'settings.githubTokenSaved' : 'settings.githubTokenSavedNoEnd'
}
