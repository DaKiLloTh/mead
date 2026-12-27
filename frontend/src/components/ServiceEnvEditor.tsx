import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { Trans, useTranslation } from 'react-i18next'
import { api, type ServiceEnv } from '../lib/api'
import { useConfirm } from '../context/ConfirmContext'
import ErrorAlert from './ErrorAlert'

interface Props {
  name: string
  running: boolean
  /** Who the service runs as. Homebrew ignores the file for root. */
  user: string
  /** Restarts the service, so the new environment applies. */
  onRestart: () => void
}

/**
 * Extra environment variables for a service, one KEY=value per line, saved in
 * the file Homebrew reads when it writes the service (see
 * internal/brew/serviceenv.go). They apply on the next restart.
 */
export default function ServiceEnvEditor({ name, running, user, onRestart }: Props) {
  const { t } = useTranslation()
  const confirm = useConfirm()
  const open = useSignal(false)
  const env = useSignal<ServiceEnv | null>(null)
  const draft = useSignal('')
  const busy = useSignal(false)
  const saved = useSignal(false)
  const error = useSignal<string | null>(null)

  async function load() {
    try {
      const v = await api.serviceEnv(name)
      env.value = v
      draft.value = v.text
    } catch (e) {
      error.value = String(e)
    }
  }

  useSignalEffect(() => {
    if (open.value && !untracked(() => env.value)) untracked(() => void load())
  })

  function toggle() {
    open.value = !open.value
    saved.value = false
  }

  async function save() {
    busy.value = true
    error.value = null
    saved.value = false
    try {
      await api.setServiceEnv(name, draft.value)
    } catch (e) {
      error.value = String(e)
      busy.value = false
      return
    }
    await load()
    busy.value = false
    saved.value = true
    if (!running) return
    const { ok } = await confirm({
      title: t('services.envRestartTitle', { name }),
      body: t('services.envRestartBody'),
      confirmLabel: t('services.envRestartConfirm'),
    })
    if (ok) onRestart()
  }

  const dirty = env.value !== null && draft.value !== env.value.text
  const root = user === 'root'
  const id = `service-env-${name}`

  return (
    <div className="space-y-2">
      <button
        type="button"
        className="btn btn-xs btn-ghost"
        aria-expanded={open.value}
        aria-controls={id}
        onClick={toggle}
      >
        {t('services.environment')}
      </button>
      {open.value && (
        <div id={id} className="space-y-2">
          {root ? (
            <p className="text-base-content/60">{t('services.envRoot')}</p>
          ) : (
            <>
              <p className="text-base-content/60">
                <Trans
                  i18nKey="services.envDescription"
                  values={{ path: env.value?.path ?? '' }}
                  components={{ path: <span className="font-mono break-all" /> } as any}
                />
              </p>
              <textarea
                className="textarea textarea-sm w-full font-mono text-xs"
                rows={5}
                spellcheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                aria-label={t('services.environment')}
                placeholder={t('services.envPlaceholder')}
                value={draft.value}
                disabled={busy.value || env.value === null}
                onInput={(e) => {
                  draft.value = e.currentTarget.value
                  saved.value = false
                }}
              />
              {error.value && <ErrorAlert title={t('services.envError')} message={error.value} bee={false} />}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="btn btn-xs btn-primary"
                  disabled={busy.value || !dirty}
                  onClick={() => void save()}
                >
                  {t('common.save')}
                </button>
                {dirty && (
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost"
                    disabled={busy.value}
                    onClick={() => (draft.value = env.value?.text ?? '')}
                  >
                    {t('common.cancel')}
                  </button>
                )}
                {saved.value && !dirty && (
                  <span role="status" className="text-success">
                    {running ? t('services.envSavedRunning') : t('services.envSaved')}
                  </span>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
