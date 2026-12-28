import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { Trans, useTranslation } from 'react-i18next'
import { api } from '../lib/api'
import {
  ALL_FIELDS,
  ALL_PROXY,
  API_DOMAIN,
  BOTTLE_DOMAIN,
  BREW_GIT_REMOTE,
  HTTPS_PROXY,
  MIRROR_FIELDS,
  MIRROR_PRESETS,
  matchPreset,
  mirrorError,
  proxyError,
} from '../lib/mirrors'
import ErrorAlert from './ErrorAlert'

type Settings = Awaited<ReturnType<typeof api.brewSettings>>

const LABELS: Record<string, string> = {
  [BOTTLE_DOMAIN]: 'settings.mirrorBottles',
  [API_DOMAIN]: 'settings.mirrorApi',
  [BREW_GIT_REMOTE]: 'settings.mirrorGit',
  [HTTPS_PROXY]: 'settings.proxyHttps',
  [ALL_PROXY]: 'settings.proxyAll',
}

// Settings card for download mirrors and a proxy. They are saved in the user's
// brew.env (see internal/brew/envfile.go), so mead's brew commands and the
// Terminal use the same ones.
export default function MirrorSettings() {
  const { t } = useTranslation()
  const settings = useSignal<Settings | null>(null)
  const drafts = useSignal<Record<string, string>>({})
  const busy = useSignal(false)
  const error = useSignal<string | null>(null)

  async function load() {
    try {
      settings.value = await api.brewSettings()
    } catch (e) {
      error.value = String(e)
    }
  }

  useSignalEffect(() => untracked(() => void load()))

  const find = (name: string) => settings.value?.settings.find((s) => s.name === name)
  // What the file says now, with an unsaved edit on top.
  const current = (name: string) => drafts.value[name] ?? find(name)?.value ?? ''
  const invalid = (name: string) =>
    (MIRROR_FIELDS as readonly string[]).includes(name)
      ? mirrorError(current(name).trim())
      : proxyError(current(name).trim())
  const dirty = ALL_FIELDS.filter(
    (name) => name in drafts.value && drafts.value[name].trim() !== (find(name)?.value ?? '')
  )
  const anyInvalid = ALL_FIELDS.some((name) => invalid(name))
  const values = Object.fromEntries(ALL_FIELDS.map((name) => [name, current(name).trim()]))
  const preset = matchPreset(values)

  function edit(name: string, value: string) {
    drafts.value = { ...drafts.value, [name]: value }
  }

  function applyPreset(id: string) {
    const p = MIRROR_PRESETS.find((x) => x.id === id)
    drafts.value = { ...drafts.value, ...Object.fromEntries(MIRROR_FIELDS.map((f) => [f, p?.values[f] ?? ''])) }
  }

  async function save() {
    busy.value = true
    error.value = null
    for (const name of dirty) {
      const value = drafts.value[name].trim()
      try {
        await (value === '' ? api.resetBrewSetting(name) : api.setBrewSetting(name, value))
      } catch (e) {
        error.value = String(e)
        break
      }
    }
    await load()
    // After a failure the edits stay, so nothing typed is lost. Fields that did
    // save now match the file and stop counting as changed.
    if (!error.value) drafts.value = {}
    busy.value = false
  }

  if (!settings.value && !error.value) return null

  const field = (name: string, placeholder: string) => {
    const s = find(name)
    if (!s) return null
    const bad = invalid(name)
    const id = `mirror-${name}`
    return (
      <div className="space-y-0.5" key={name}>
        <label className="text-sm" htmlFor={id}>
          {t(LABELS[name])}
        </label>
        <input
          id={id}
          type="text"
          className={`input input-sm w-full font-mono ${bad ? 'input-error' : ''}`}
          placeholder={placeholder}
          value={current(name)}
          disabled={busy.value || s.lockedBy !== ''}
          aria-invalid={bad}
          onInput={(e) => edit(name, e.currentTarget.value)}
        />
        {bad && (
          <p className="text-xs text-error">
            {t(
              (MIRROR_FIELDS as readonly string[]).includes(name) ? 'settings.mirrorInvalid' : 'settings.proxyInvalid'
            )}
          </p>
        )}
        {s.lockedBy && (
          <p className="text-xs text-base-content/60">{t('settings.homebrewLocked', { path: s.lockedBy })}</p>
        )}
      </div>
    )
  }

  return (
    <div className="card card-border bg-base-200 shadow-card">
      <div data-guide="settings-mirrors" className="card-body">
        <h3 className="card-title text-[15px] font-semibold">{t('settings.mirrorTitle')}</h3>
        <p className="text-sm text-base-content/70">
          <Trans
            i18nKey="settings.mirrorDescription"
            values={{ path: settings.value?.path ?? 'brew.env' }}
            components={{ path: <span className="font-mono" /> } as any}
          />
        </p>
        <div role="alert" className="alert alert-warning alert-soft text-sm">
          {t('settings.mirrorWarning')}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-sm" htmlFor="mirror-preset">
            {t('settings.mirrorPreset')}
          </label>
          <select
            id="mirror-preset"
            className="select select-sm w-fit"
            value={preset?.id ?? ''}
            disabled={busy.value}
            onChange={(e) => applyPreset(e.currentTarget.value)}
          >
            <option value="">
              {preset || !MIRROR_FIELDS.some((f) => current(f)) ? t('settings.mirrorNone') : t('settings.mirrorCustom')}
            </option>
            {MIRROR_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        {field(BOTTLE_DOMAIN, 'https://ghcr.io/v2/homebrew/core')}
        {field(API_DOMAIN, 'https://formulae.brew.sh/api')}
        {field(BREW_GIT_REMOTE, 'https://github.com/Homebrew/brew')}
        {field(HTTPS_PROXY, 'http://127.0.0.1:7890')}
        {field(ALL_PROXY, 'socks5://127.0.0.1:1080')}
        <p className="text-xs text-base-content/60">{t('settings.mirrorNote')}</p>
        {error.value && (
          <ErrorAlert title={t('settings.mirrorFailedTitle')} message={error.value} className="text-sm" bee={false} />
        )}
        <div className="flex gap-2">
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={busy.value || dirty.length === 0 || anyInvalid}
            onClick={() => void save()}
          >
            {t('common.save')}
          </button>
          {dirty.length > 0 && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              disabled={busy.value}
              onClick={() => (drafts.value = {})}
            >
              {t('common.cancel')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
