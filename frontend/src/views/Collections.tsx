import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { api, Collection } from '../lib/api'
import { useJobs } from '../context/JobsContext'
import { bump } from '../context/RefreshSignal'
import { DownloadIcon, GridIcon } from '../components/Icons'
import PageTitle from '../components/PageTitle'
import { collectionKey } from '../lib/collectionText'

export default function Collections() {
  const { t } = useTranslation()
  const { runAction } = useJobs()
  const collections = useSignal<Collection[]>([])
  const installing = useSignal<string | null>(null)

  useSignalEffect(() =>
    untracked(() => {
      api.getCollections().then((v) => (collections.value = v))
    })
  )

  async function install(c: Collection) {
    installing.value = c.name
    await runAction(() => api.installCollection(c.name))
    installing.value = null
    bump()
  }

  return (
    <div className="p-6">
      <PageTitle className="mb-1">{t('collections.title')}</PageTitle>
      <p className="text-(--text-muted) text-sm mb-4">{t('collections.subtitle')}</p>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {collections.value.map((c) => (
          <div
            key={c.name}
            className="card card-border card-sm bg-base-200 shadow-card transition-colors hover:border-primary/60"
          >
            <div className="card-body">
              <h2 className="card-title text-base">
                <GridIcon className="size-4 text-primary" />{' '}
                {t(`collections.items.${collectionKey(c.name)}.name`, { defaultValue: c.name })}
              </h2>
              <p className="text-sm text-(--text-muted)">
                {t(`collections.items.${collectionKey(c.name)}.description`, { defaultValue: c.description })}
              </p>
              <div className="flex flex-wrap gap-1 mt-1">
                {c.packages.map((p) => (
                  <span key={p.name} className="badge badge-sm bg-surface-hi border-base-300 font-mono">
                    {p.name}
                  </span>
                ))}
              </div>
              <div className="card-actions mt-2">
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={installing.value === c.name}
                  onClick={() => install(c)}
                >
                  {installing.value === c.name ? (
                    <span className="loading loading-spinner loading-xs" />
                  ) : (
                    <DownloadIcon className="size-4" />
                  )}
                  {t('collections.installAll')}
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
