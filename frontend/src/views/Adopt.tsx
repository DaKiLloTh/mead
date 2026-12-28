import { useSignal } from '@preact/signals'
import { Trans, useTranslation } from 'react-i18next'
import { api, AdoptCandidate } from '../lib/api'
import { useJobs } from '../context/JobsContext'
import { useConfirm } from '../context/ConfirmContext'
import { bump } from '../context/RefreshSignal'
import { adoptSignal, markAdopted, scanAdoptable } from '../context/AdoptSignal'
import { DownloadIcon, SearchIcon, AlertIcon, CheckIcon } from '../components/Icons'
import PackageDetailModal, { DetailTarget } from '../components/PackageDetailModal'
import ErrorAlert from '../components/ErrorAlert'
import ResultCard from '../components/ResultCard'
import PageTitle from '../components/PageTitle'
import EmptyState from '../components/EmptyState'
import SummaryStat from '../components/SummaryStat'

// Whether the installed app's version differs from the cask's, meaning
// brew's --adopt (which only succeeds for an identical on-disk version)
// won't work and AdoptCask needs to pass force=true (--force) instead, to
// download and overwrite the app with the cask's version. See AdoptCask
// and buildAdoptCaskArgs in internal/app/app.go for the brew-side half of
// this: a live adopt attempt on a version-mismatched app failed outright
// with brew's own "the bundle short version ... is X but is Y" error.
function needsForceAdopt(c: AdoptCandidate): boolean {
  return !!c.installedVersion && !!c.caskVersion && c.installedVersion !== c.caskVersion
}

export default function Adopt() {
  const { t } = useTranslation()
  const { runAction } = useJobs()
  const confirm = useConfirm()
  const { items: candidates, scanning, error } = adoptSignal.value
  const adopting = useSignal<string | null>(null)
  const detail = useSignal<DetailTarget | null>(null)

  async function adopt(c: AdoptCandidate) {
    const force = needsForceAdopt(c)
    if (c.matchConfidence === 'possible') {
      const body = t('adopt.possibleMatchWarningBody', {
        appName: c.appName,
        caskToken: c.caskToken,
        reason: c.matchReason || '',
      })
      const { ok } = await confirm({
        title: t('adopt.possibleMatchWarningTitle'),
        body: force ? `${body} ${t('adopt.possibleMatchForceWarningExtra')}` : body,
        danger: true,
        confirmLabel: t('adopt.possibleMatchConfirmLabel'),
      })
      if (!ok) return
    }
    if (c.possibleDowngrade) {
      const { ok } = await confirm({
        title: t('adopt.downgradeWarningTitle'),
        body: t('adopt.downgradeWarningBody', {
          appName: c.appName,
          installed: c.installedVersion,
          caskToken: c.caskToken,
          cask: c.caskVersion,
        }),
        danger: true,
        confirmLabel: t('adopt.downgradeConfirmLabel'),
      })
      if (!ok) return
    }
    adopting.value = c.caskToken
    await runAction(() => api.adoptCask(c.caskToken, force))
    adopting.value = null
    markAdopted(c.caskToken)
    bump()
  }

  return (
    <div className="p-6">
      <PageTitle>{t('adopt.title')}</PageTitle>
      <p className="text-(--text-muted) text-sm mb-4">
        <Trans i18nKey="adopt.subtitle" components={{ path: <span className="font-mono" /> } as any} />
      </p>

      <button
        data-guide="adopt-scan"
        type="button"
        className="btn btn-sm btn-primary mb-4"
        disabled={scanning}
        onClick={scanAdoptable}
      >
        {scanning ? <span className="loading loading-spinner loading-xs" /> : <SearchIcon className="size-4" />}
        {candidates ? t('adopt.rescanButton') : t('adopt.scanButton')}
      </button>

      {scanning && <p className="text-sm text-(--text-muted)">{t('adopt.scanningHint')}</p>}

      {error && !scanning && <ErrorAlert title={t('adopt.scanFailedTitle')} message={error} className="text-sm mb-4" />}

      {candidates && !scanning && (
        <>
          {candidates.length === 0 ? (
            <div role="status">
              <EmptyState pose="smug">{t('adopt.nothingToAdopt')}</EmptyState>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-3 max-w-md">
                <SummaryStat label={t('adopt.statFound')} value={candidates.length} />
                <SummaryStat
                  label={t('adopt.statPossible')}
                  value={candidates.filter((c) => c.matchConfidence === 'possible').length}
                  tone={candidates.some((c) => c.matchConfidence === 'possible') ? 'warn' : 'default'}
                />
              </div>
              {candidates.map((c) => {
                const versionsDiffer = needsForceAdopt(c)
                const adoptLabel = c.possibleDowngrade
                  ? t('adopt.adoptAndDowngradeButton')
                  : versionsDiffer
                    ? t('adopt.adoptAndUpdateButton')
                    : t('adopt.adoptButton')

                return (
                  <ResultCard
                    key={c.appPath}
                    title={c.appName}
                    description={c.caskDesc}
                    onClick={() => (detail.value = { name: c.caskToken, isCask: true })}
                    headerRight={
                      <>
                        {c.matchConfidence === 'possible' ? (
                          <AlertIcon className="size-4 text-warning" />
                        ) : (
                          <CheckIcon className="size-4 text-success" />
                        )}
                        {c.matchConfidence === 'possible' ? (
                          <span className="badge badge-warning badge-soft badge-sm" title={c.matchReason || undefined}>
                            {t('adopt.matchPossible')}
                          </span>
                        ) : (
                          <span className="badge badge-success badge-soft badge-sm">{t('adopt.matchExact')}</span>
                        )}
                      </>
                    }
                    footerLeft={
                      <div
                        className={`text-xs font-mono wrap-break-word flex items-center gap-1.5 ${c.possibleDowngrade ? 'text-warning' : ''}`}
                      >
                        {c.possibleDowngrade && <AlertIcon className="size-3 shrink-0" />}
                        <span>{c.installedVersion || t('adopt.versionUnknown')}</span>
                        <span className="text-base-content/60 shrink-0">→</span>
                        <span>{c.caskVersion || t('adopt.versionUnknown')}</span>
                      </div>
                    }
                    footerRight={
                      <button
                        data-guide="adopt-row-adopt"
                        type="button"
                        className="btn btn-xs btn-primary shrink-0"
                        disabled={adopting.value === c.caskToken}
                        onClick={() => adopt(c)}
                      >
                        {adopting.value === c.caskToken ? (
                          <span className="loading loading-spinner loading-xs" />
                        ) : (
                          <DownloadIcon className="size-3.5" />
                        )}
                        {adoptLabel}
                      </button>
                    }
                  >
                    <div className="text-xs wrap-break-word">
                      <span className="text-base-content/50">{t('adopt.caskLabel')} </span>
                      <button
                        type="button"
                        className="font-mono link"
                        onClick={() => (detail.value = { name: c.caskToken, isCask: true })}
                      >
                        {c.caskToken}
                      </button>
                    </div>

                    {c.isAppStoreApp && (
                      <div role="status" className="alert alert-warning alert-soft text-xs py-2 px-3 items-start">
                        <AlertIcon className="size-3.5 shrink-0 mt-0.5" />
                        <span>{t('adopt.appStoreWarning')}</span>
                      </div>
                    )}
                  </ResultCard>
                )
              })}
            </div>
          )}
        </>
      )}

      <PackageDetailModal target={detail.value} onClose={() => (detail.value = null)} onChanged={bump} />
    </div>
  )
}
