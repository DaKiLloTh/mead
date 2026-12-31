import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { api, ReleaseNotes as Notes } from '../lib/api'
import ExternalLink from './ExternalLink'
import LoadingRow from './LoadingRow'
import { ExternalLinkIcon } from './Icons'
import { showSetting } from '../context/SettingsSignal'

/** "2026-12-02T10:00:00Z" as a short date, or '' when it can't be read. */
export function releaseDate(iso: string, locale?: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' })
}

/**
 * What's new in a package's update. Fetched when this is shown, from the
 * package's GitHub releases (see internal/releasenotes), so nothing is asked
 * of GitHub until the user opens it. Key it on the package.
 */
export default function ReleaseNotes({ name, isCask }: { name: string; isCask: boolean }) {
  const { t, i18n } = useTranslation()
  const notes = useSignal<Notes | null>(null)
  const error = useSignal<string | null>(null)
  // Whether a GitHub token is saved, known once GitHub has limited the requests.
  const hasToken = useSignal(false)

  useSignalEffect(() =>
    untracked(() => {
      api
        .releaseNotes(name, isCask)
        .then((n) => {
          notes.value = n
          if (n.rateLimited) {
            api
              .githubTokenStatus()
              .then((s) => (hasToken.value = s.saved))
              .catch(() => {})
          }
        })
        .catch((e) => (error.value = String(e)))
    })
  )

  const n = notes.value
  const more = n?.url ? (
    <ExternalLink href={n.url} className="link inline-flex items-center gap-1">
      {n.repo ? t('releaseNotes.openOnGitHub') : t('releaseNotes.openHomepage')}
      <ExternalLinkIcon className="size-3" />
    </ExternalLink>
  ) : null

  return (
    <div className="px-2 py-3 text-sm space-y-3" aria-live="polite">
      {error.value ? (
        <>
          <p className="text-error">{t('releaseNotes.failed', { error: error.value })}</p>
          {more}
        </>
      ) : !n ? (
        <LoadingRow bee={false}>{t('releaseNotes.loading')}</LoadingRow>
      ) : n.rateLimited ? (
        <>
          <p className="text-base-content" data-testid="release-notes-limited">
            {t('releaseNotes.rateLimited')}{' '}
            {hasToken.value ? t('releaseNotes.rateLimitedWithToken') : t('releaseNotes.rateLimitedAddToken')}
          </p>
          {!hasToken.value && (
            <button type="button" className="btn btn-sm" onClick={() => showSetting('settings-github-token')}>
              {t('releaseNotes.rateLimitedSettings')}
            </button>
          )}
          {more}
        </>
      ) : n.releases.length === 0 ? (
        <>
          <p className="text-base-content/70">{n.repo ? t('releaseNotes.none') : t('releaseNotes.notOnGitHub')}</p>
          {more}
        </>
      ) : (
        <>
          {n.releases.map((r) => (
            <section key={r.tag} className="space-y-1">
              <h3 className="font-bold flex flex-wrap items-baseline gap-x-2">
                <span className="break-all">{r.name || r.tag}</span>
                {r.name && r.name !== r.tag && <span className="font-mono text-xs text-base-content/60">{r.tag}</span>}
                {r.published && (
                  <span className="text-xs font-normal text-base-content/60">
                    {releaseDate(r.published, i18n.resolvedLanguage)}
                  </span>
                )}
              </h3>
              {r.body ? (
                <pre
                  className="whitespace-pre-wrap break-words font-sans text-sm max-h-60 overflow-y-auto rounded-field bg-base-100 border border-base-300 p-3"
                  tabIndex={0}
                >
                  {r.body}
                </pre>
              ) : (
                <p className="text-base-content/60">{t('releaseNotes.noText')}</p>
              )}
            </section>
          ))}
          {more}
        </>
      )}
    </div>
  )
}
