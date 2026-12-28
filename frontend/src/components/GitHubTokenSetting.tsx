import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { useId } from 'preact/hooks'
import { useTranslation } from 'react-i18next'
import { api, type GitHubLimit, type GitHubTokenStatus } from '../lib/api'
import { limitMessage, savedKey } from '../lib/githubToken'
import { useConfirm } from '../context/ConfirmContext'
import { CheckIcon } from './Icons'
import ErrorAlert from './ErrorAlert'

/**
 * Settings card for the optional GitHub token (internal/ghtoken, internal/keychain). It is kept in the macOS
 * Keychain and used for release notes and as HOMEBREW_GITHUB_API_TOKEN for brew. Once saved it never comes
 * back to this window: the card shows only that one is saved and how it ends.
 */
export default function GitHubTokenSetting() {
  const { t, i18n } = useTranslation()
  const confirm = useConfirm()
  const uid = useId()
  const status = useSignal<GitHubTokenStatus | null>(null)
  const draft = useSignal('')
  const replacing = useSignal(false)
  const busy = useSignal<'' | 'save' | 'test' | 'remove'>('')
  const limit = useSignal<GitHubLimit | null>(null)
  const error = useSignal<string | null>(null)

  useSignalEffect(() =>
    untracked(() => {
      api
        .githubTokenStatus()
        .then((s) => (status.value = s))
        .catch((e) => (error.value = String(e)))
    })
  )

  async function reload() {
    status.value = await api.githubTokenStatus()
  }

  async function save() {
    busy.value = 'save'
    error.value = null
    limit.value = null
    try {
      await api.saveGithubToken(draft.value)
      draft.value = ''
      replacing.value = false
      await reload()
    } catch (e) {
      error.value = String(e)
    } finally {
      busy.value = ''
    }
  }

  async function test() {
    busy.value = 'test'
    error.value = null
    limit.value = null
    try {
      // An empty field tests the saved token, which stays on the Mac.
      limit.value = await api.testGithubToken(draft.value)
    } catch (e) {
      error.value = String(e)
    } finally {
      busy.value = ''
    }
  }

  async function remove() {
    const { ok } = await confirm({
      title: t('settings.githubTokenRemoveTitle'),
      body: t('settings.githubTokenRemoveBody'),
      confirmLabel: t('settings.githubTokenRemove'),
      danger: true,
    })
    if (!ok) return
    busy.value = 'remove'
    error.value = null
    limit.value = null
    try {
      await api.removeGithubToken()
      await reload()
    } catch (e) {
      error.value = String(e)
    } finally {
      busy.value = ''
    }
  }

  const s = status.value
  const showField = !!s && (!s.saved || replacing.value)
  const result = limit.value ? limitMessage(limit.value, i18n.resolvedLanguage) : null

  return (
    <div className="card card-border bg-base-200 shadow-card">
      <div data-guide="settings-github-token" className="card-body">
        <h3 className="card-title text-[15px] font-semibold">{t('settings.githubTokenTitle')}</h3>
        <p className="text-sm text-base-content/70">{t('settings.githubTokenDescription')}</p>
        <p className="text-sm text-base-content/70">{t('settings.githubTokenHelp')}</p>

        {s?.saved && (
          <p className="text-sm flex items-center gap-2" data-testid="github-token-saved">
            <CheckIcon className="size-4 text-success" aria-hidden="true" />
            <span>{t(savedKey(s.last4), { last4: s.last4 })}</span>
          </p>
        )}
        {s && !s.saved && <p className="text-sm text-base-content/60">{t('settings.githubTokenNone')}</p>}

        {showField && (
          <div className="space-y-1">
            <label htmlFor={`${uid}-token`} className="text-sm font-medium">
              {t('settings.githubTokenLabel')}
            </label>
            <input
              id={`${uid}-token`}
              type="password"
              className="input input-sm w-full max-w-md font-mono"
              value={draft.value}
              placeholder="github_pat_…"
              autocomplete="off"
              spellcheck={false}
              autocapitalize="off"
              onInput={(e) => (draft.value = e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && draft.value.trim() && !busy.value) void save()
              }}
            />
          </div>
        )}

        {s && (
          <div className="flex flex-wrap items-center gap-2">
            {showField && (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={!draft.value.trim() || !!busy.value}
                onClick={() => void save()}
              >
                {busy.value === 'save' && <span className="loading loading-spinner loading-xs" />}
                {t('settings.githubTokenSave')}
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              disabled={!!busy.value || (!s.saved && !draft.value.trim())}
              onClick={() => void test()}
            >
              {busy.value === 'test' && <span className="loading loading-spinner loading-xs" />}
              {t('settings.githubTokenTest')}
            </button>
            {s.saved && !replacing.value && (
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => (replacing.value = true)}>
                {t('settings.githubTokenReplace')}
              </button>
            )}
            {s.saved && replacing.value && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  replacing.value = false
                  draft.value = ''
                }}
              >
                {t('common.cancel')}
              </button>
            )}
            {s.saved && (
              <button
                type="button"
                className="btn btn-sm btn-ghost text-error"
                disabled={!!busy.value}
                onClick={() => void remove()}
              >
                {t('settings.githubTokenRemove')}
              </button>
            )}
          </div>
        )}

        <div aria-live="polite" className="space-y-2">
          {busy.value === 'test' && (
            <p role="status" className="text-sm text-base-content/70">
              {t('settings.githubTokenTesting')}
            </p>
          )}
          {result && limit.value && (
            <p
              role="status"
              data-testid="github-token-result"
              className={`text-sm ${limit.value.authenticated ? 'text-success' : 'text-base-content/80'}`}
            >
              {t(result.key, result.values)}
            </p>
          )}
          {error.value && (
            <ErrorAlert title={t('settings.githubTokenError')} message={error.value} className="text-sm" bee={false} />
          )}
        </div>
        <p className="text-xs text-base-content/60">{t('settings.githubTokenNetwork')}</p>
      </div>
    </div>
  )
}
