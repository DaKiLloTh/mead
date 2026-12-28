import { useSignal } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { type TrustEntry } from '../lib/api'
import { useTrust } from '../lib/trust'
import { useRefreshEffect } from '../context/RefreshSignal'
import { loadTaps, tapsSignal, untrustedTaps } from '../context/TapsSignal'
import { loadTrust, trustSignal } from '../context/TrustSignal'
import ErrorAlert from './ErrorAlert'
import LoadingRow from './LoadingRow'
import StatusBanner from './StatusBanner'
import TableShell from './TableShell'

/** The entry's date, in the reader's language, or null when only a terminal ever set it. */
function trustedOn(entry: TrustEntry, locale: string): string | null {
  const when = entry.trustedAt ? new Date(entry.trustedAt) : null
  return when && !Number.isNaN(when.getTime()) ? when.toLocaleDateString(locale, { dateStyle: 'medium' }) : null
}

/**
 * Security's Trust tab: everything Homebrew has been told to trust, what each entry lets it load, and the taps it
 * is still ignoring. Trusting lets code written by the tap's owner run on this Mac, so every change asks first.
 */
export default function TrustTab() {
  const { t, i18n } = useTranslation()
  const { trust, untrust } = useTrust()
  const busy = useSignal<string | null>(null)

  useRefreshEffect(() => {
    void loadTrust()
    void loadTaps()
  })

  const { list, loading, error } = trustSignal.value
  const waiting = untrustedTaps.value
  // The taps load apart from the list. Until they have, "nothing is waiting" would be a guess.
  const checking = tapsSignal.value.loading && tapsSignal.value.taps.length === 0
  const entries = list?.entries ?? []

  async function change(key: string, action: () => Promise<boolean>) {
    busy.value = key
    try {
      await action()
    } finally {
      busy.value = null
    }
  }

  if (!list && loading) return <LoadingRow>{t('common.loading')}</LoadingRow>
  if (!list && error) {
    return <ErrorAlert title={t('security.trust.errorTitle')} message={error} onRetry={() => void loadTrust()} />
  }
  if (list && !list.supported) {
    return (
      <div role="status" className="alert alert-info alert-soft text-sm">
        {t('security.trust.unsupported')}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <StatusBanner
        tone={checking ? 'idle' : waiting.length > 0 ? 'warn' : 'ok'}
        title={
          checking
            ? t('security.trust.bannerChecking')
            : waiting.length > 0
              ? t('security.trust.bannerWaiting', { count: waiting.length })
              : t('security.trust.bannerOk')
        }
      >
        {t('security.trust.description')}
      </StatusBanner>

      {error && (
        <ErrorAlert
          title={t('security.trust.errorTitle')}
          message={error}
          onRetry={() => void loadTrust()}
          bee={false}
        />
      )}

      {waiting.length > 0 && (
        <section aria-labelledby="trust-waiting" className="space-y-2">
          <h3 id="trust-waiting" className="text-sm font-semibold">
            {t('security.trust.waitingHeading')}
          </h3>
          <p className="text-xs text-(--text-muted)">{t('security.trust.waitingHint')}</p>
          <ul className="rounded-box border border-base-300 bg-base-200 shadow-card divide-y divide-base-300">
            {waiting.map((name) => (
              <li key={name} className="flex items-center gap-2 px-3 py-2">
                <span className="font-mono text-sm wrap-anywhere min-w-0 flex-1">{name}</span>
                <span className="text-xs text-(--text-muted) shrink-0">
                  {t('security.trust.waitingCounts', {
                    formulaCount: tapsSignal.value.taps.find((x) => x.name === name)?.formulaCount ?? 0,
                    caskCount: tapsSignal.value.taps.find((x) => x.name === name)?.caskCount ?? 0,
                  })}
                </span>
                <button
                  data-guide="security-trust-grant"
                  type="button"
                  className="btn btn-xs btn-primary"
                  aria-label={t('security.trust.trustNamed', { name })}
                  disabled={busy.value !== null}
                  onClick={() => void change(`tap:${name}`, () => trust('tap', name))}
                >
                  {t('security.trust.trustTap')}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="trust-list" className="space-y-2">
        <h3 id="trust-list" className="text-sm font-semibold">
          {t('security.trust.listHeading', { count: entries.length })}
        </h3>
        {entries.length === 0 ? (
          <p className="text-sm text-(--text-muted) rounded-box border border-base-300 bg-base-200 shadow-card px-4 py-6 text-center">
            {t('security.trust.empty')}
          </p>
        ) : (
          <TableShell
            colgroup={[
              <col />,
              <col className="hidden @xl:table-column w-24" />,
              <col className="hidden @3xl:table-column w-[28rem]" />,
              <col className="hidden @xl:table-column w-28" />,
              <col className="w-32" />,
            ]}
          >
            <thead>
              <tr>
                <th>{t('security.trust.colName')}</th>
                <th className="hidden @xl:table-cell">{t('security.trust.colKind')}</th>
                <th className="hidden @3xl:table-cell">{t('security.trust.colAllows')}</th>
                <th className="hidden @xl:table-cell">{t('security.trust.colWhen')}</th>
                <th>
                  <span className="sr-only">{t('security.trust.colActions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => {
                const key = `${e.kind}:${e.name}`
                const when = trustedOn(e, i18n.language)
                const allows = t(`security.trust.allows.${e.kind}`, { tap: e.tap, item: e.item })
                return (
                  <tr key={key}>
                    <td className="font-mono text-xs align-top">
                      <span className="wrap-anywhere">{e.name}</span>
                      <span className="badge badge-sm badge-outline ml-1.5 font-sans whitespace-nowrap @xl:hidden">
                        {t(`security.trust.kind.${e.kind}`)}
                      </span>
                      {e.byRemote && (
                        <div className="font-sans text-(--text-muted) mt-0.5">{t('security.trust.byRemote')}</div>
                      )}
                      <div className="font-sans text-(--text-muted) mt-1 whitespace-normal @3xl:hidden">{allows}</div>
                    </td>
                    <td className="hidden @xl:table-cell align-top">
                      <span className="badge badge-sm badge-outline">{t(`security.trust.kind.${e.kind}`)}</span>
                    </td>
                    <td className="hidden @3xl:table-cell text-xs whitespace-normal align-top">{allows}</td>
                    <td className="hidden @xl:table-cell text-xs align-top">
                      {when ?? (
                        <span className="text-(--text-muted)" title={t('security.trust.notRecordedHint')}>
                          {t('security.trust.notRecorded')}
                        </span>
                      )}
                    </td>
                    <td className="align-top">
                      <button
                        data-guide="security-trust-revoke"
                        type="button"
                        className="btn btn-xs btn-ghost"
                        aria-label={t('security.trust.revokeNamed', { name: e.name })}
                        disabled={busy.value !== null}
                        onClick={() => void change(key, () => untrust(e.kind, e.name, e.tap))}
                      >
                        {t('security.trust.revoke')}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </TableShell>
        )}
        <p className="text-xs text-(--text-muted)">{t('security.trust.footnote')}</p>
      </section>
    </div>
  )
}
