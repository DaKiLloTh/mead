import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { useTranslation } from 'react-i18next'
import { api, type MacOutlook, type OutlookPackage } from '../lib/api'
import ExternalLink from './ExternalLink'

export const HOMEBREW_7_POST = 'https://brew.sh/2026/09/13/homebrew-7.0.0/'
export const SUPPORT_TIERS = 'https://docs.brew.sh/Support-Tiers'

/** "2027-09-01" as a full date and "2027-09" as a month and year, in the user's language. */
export function formatOutlookDate(date: string, locale: string): string {
  const [y, m, d] = date.split('-').map(Number)
  if (!y || !m) return date
  try {
    return d
      ? new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(locale, { dateStyle: 'long', timeZone: 'UTC' })
      : new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(locale, { year: 'numeric', month: 'long', timeZone: 'UTC' })
  } catch {
    return date
  }
}

function PackageList({
  title,
  help,
  packages,
  tone,
}: {
  title: string
  help: string
  packages: OutlookPackage[]
  tone: 'warning' | 'neutral'
}) {
  if (packages.length === 0) return null
  return (
    <details className="rounded-box border border-base-300 bg-floor">
      <summary className="cursor-pointer p-3 flex items-center gap-2 text-sm font-medium">
        <span className="flex-1 min-w-0">{title}</span>
        <span className={`badge badge-sm ${tone === 'warning' ? 'badge-warning badge-soft' : 'badge-ghost'}`}>
          {packages.length}
        </span>
      </summary>
      <div className="px-3 pb-3 space-y-2">
        <p className="text-xs text-base-content/70">{help}</p>
        <ul className="flex flex-wrap gap-1.5 max-h-48 overflow-auto">
          {packages.map((p) => (
            <li key={p.name} className="badge badge-ghost font-mono text-xs" title={p.version}>
              {p.name}
            </li>
          ))}
        </ul>
      </div>
    </details>
  )
}

/**
 * What Homebrew's support plans mean for this Mac: which installed formulae
 * build from source, which may lose their bottles, and what changes when.
 * It shows only on an Intel Mac or a macOS that Homebrew has stopped testing or
 * is about to, and stays out of the way if the check fails.
 */
export default function MacOutlookCard() {
  const { t, i18n } = useTranslation()
  const outlook = useSignal<MacOutlook | null>(null)

  useSignalEffect(() =>
    untracked(() => {
      api
        .macOutlook()
        .then((o) => (outlook.value = o))
        .catch(() => {})
    })
  )

  const o = outlook.value
  if (!o || !o.relevant) return null
  const locale = i18n.language
  const intel = o.arch === 'x86_64'
  const noneListed = o.builtFromSource.length + o.noBottle.length + o.atRisk.length === 0
  const os = o.macos || o.macosName
  return (
    <section
      aria-labelledby="mac-outlook-title"
      className="rounded-box border border-base-300 border-l-4 border-l-warning bg-base-200 shadow-card p-4 space-y-3"
    >
      <div>
        <h2 id="mac-outlook-title" className="font-semibold">
          {t('outlook.title')}
        </h2>
        <p className="text-sm text-base-content/70">
          {t(intel ? 'outlook.hostIntel' : 'outlook.hostApple', { os, name: o.macosName })}
        </p>
      </div>
      <p className="text-sm">{t(`outlook.status.${o.status}`, { os })}</p>
      {o.events.length > 0 && (
        <ul className="space-y-1 text-sm">
          {o.events.map((e) => (
            <li key={e.kind + e.date} className="flex gap-2">
              <span className="font-medium shrink-0">{formatOutlookDate(e.date, locale)}</span>
              <span className="min-w-0">{t(`outlook.event.${e.kind}.${o.status}`, { os })}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="space-y-2">
        <PackageList
          title={t('outlook.sourceTitle')}
          help={t('outlook.sourceHelp')}
          packages={o.builtFromSource}
          tone="neutral"
        />
        <PackageList
          title={t('outlook.noBottleTitle')}
          help={t('outlook.noBottleHelp')}
          packages={o.noBottle}
          tone="warning"
        />
        <PackageList
          title={t('outlook.atRiskTitle')}
          help={t('outlook.atRiskHelp')}
          packages={o.atRisk}
          tone="warning"
        />
        {noneListed && (
          <p role="status" className="text-sm text-base-content/70">
            {t('outlook.allGood')}
          </p>
        )}
        {o.truncated && <p className="text-xs text-base-content/60">{t('outlook.truncated')}</p>}
      </div>
      <p className="text-xs text-base-content/60">
        {t('outlook.checked', { formulae: o.checked, tag: o.bottleTag || o.arch })} {t('outlook.sources')}{' '}
        <ExternalLink href={HOMEBREW_7_POST} className="link">
          {t('outlook.sourcePost')}
        </ExternalLink>
        {', '}
        <ExternalLink href={SUPPORT_TIERS} className="link">
          {t('outlook.sourceTiers')}
        </ExternalLink>
        . {t('outlook.checkedOn')}
      </p>
    </section>
  )
}
