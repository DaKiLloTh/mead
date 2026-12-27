import { useSignal } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { useJobs } from '../context/JobsContext'
import { bump } from '../context/RefreshSignal'
import { api, type VerifyResult } from '../lib/api'
import ErrorAlert from './ErrorAlert'
import { FingerprintIcon } from './Icons'

/** Security's Verify tab: checks formulae against Homebrew's signed build records. */
export default function VerifyTab() {
  const { t } = useTranslation()
  const { runAction } = useJobs()
  const results = useSignal<VerifyResult[] | null>(null)
  const busy = useSignal(false)
  const error = useSignal<string | null>(null)

  async function verify() {
    busy.value = true
    error.value = null
    try {
      results.value = await api.verifyPackages()
    } catch (e) {
      error.value = String(e)
    } finally {
      busy.value = false
    }
  }

  async function reinstall(names: string[]) {
    busy.value = true
    try {
      for (const name of names) await runAction(() => api.reinstall(name, false))
      bump()
    } finally {
      busy.value = false
    }
    await verify()
  }

  const all = results.value ?? []
  const named = (status: string) => all.filter((r) => (r.status as string) === status)
  const verified = named('verified')
  const failed = named('failed')
  const unreachable = named('unreachable')
  const unchecked = named('unchecked')
  const otherTap = named('otherTap')
  const names = (list: VerifyResult[]) => list.map((r) => r.name).join(', ')

  return (
    <div className="space-y-3">
      <p className="text-sm text-base-content/70">{t('security.verifyDescription')}</p>
      <button type="button" className="btn btn-sm btn-primary" disabled={busy.value} onClick={verify}>
        {busy.value ? <span className="loading loading-spinner loading-xs" /> : <FingerprintIcon className="size-4" />}
        {t('security.verifyButton')}
      </button>
      {failed.length > 0 && (
        <button
          type="button"
          className="btn btn-sm ml-2"
          disabled={busy.value}
          onClick={() => reinstall(failed.map((r) => r.name))}
        >
          {t('security.verifyReinstallAll')}
        </button>
      )}

      {error.value && (
        <ErrorAlert title={t('security.verifyErrorTitle')} message={error.value} className="text-sm" bee={false} />
      )}

      {results.value && (
        <div className="mt-2 space-y-3">
          <div className="text-sm text-base-content/60">
            {t('security.verifySummary', { verified: verified.length, total: verified.length + failed.length })}
          </div>

          {unreachable.length > 0 && (
            <div role="status" className="alert alert-warning alert-soft text-sm">
              {t('security.verifyUnreachable', { names: names(unreachable) })}
            </div>
          )}

          {failed.length === 0 && unreachable.length === 0 && verified.length > 0 && (
            <div role="status" className="alert alert-success alert-soft text-sm">
              {t('security.verifyAllGood')}
            </div>
          )}

          {failed.length > 0 && (
            <>
              <div role="alert" className="alert alert-error alert-soft text-sm">
                {t('security.verifyFailedHint')}
              </div>
              <div className="overflow-x-auto rounded-box border border-base-300">
                <table className="table table-sm table-fixed">
                  <colgroup>
                    <col className="w-40" />
                    <col className="w-24" />
                    <col />
                    <col className="w-28" />
                  </colgroup>
                  <thead>
                    <tr>
                      <th>{t('security.colPackage')}</th>
                      <th>{t('security.colVersion')}</th>
                      <th>{t('security.colProblem')}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {failed.map((r) => (
                      <tr key={r.name} className="hover:bg-base-200">
                        <td className="font-medium truncate">{r.name}</td>
                        <td className="font-mono text-xs truncate" title={r.version}>
                          {r.version}
                        </td>
                        <td className="text-xs whitespace-normal">{r.reason}</td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-xs"
                            disabled={busy.value}
                            onClick={() => reinstall([r.name])}
                          >
                            {t('common.reinstall')}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {(otherTap.length > 0 || unchecked.length > 0) && (
            <div className="text-xs text-base-content/60 space-y-1">
              {otherTap.length > 0 && <p>{t('security.verifyOtherTap', { names: names(otherTap) })}</p>}
              {unchecked.length > 0 && <p>{t('security.verifyUnchecked', { names: names(unchecked) })}</p>}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
