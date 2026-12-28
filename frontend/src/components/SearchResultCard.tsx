import { useTranslation } from 'react-i18next'
import type { SearchResult } from '../lib/api'
import ExternalLink from './ExternalLink'
import TypeBadge from './TypeBadge'
import ResultCard from './ResultCard'
import { formatInstalls } from '../lib/discover'
import { BadgeBrokenIcon, BadgeInstalledIcon, BeakerIcon, DownloadIcon, ExternalLinkIcon, TapIcon } from './Icons'

// The two official taps every formula/cask not from a third party belongs
// to. Anything else means the result comes from a tap Homebrew itself
// doesn't vet -- worth flagging on a search result specifically, since
// that's the one place in the app someone might install something they've
// never heard of before.
const OFFICIAL_TAPS = new Set(['homebrew/core', 'homebrew/cask'])

function formulaeBrewShUrl(r: SearchResult): string {
  return `https://formulae.brew.sh/${r.isCask ? 'cask' : 'formula'}/${encodeURIComponent(r.name)}`
}

interface Props {
  result: SearchResult
  installed: boolean
  busy: boolean
  onOpenDetail: () => void
  onInstall: () => void
  /** Opens the Try it panel. Only formulae (command-line tools) can be tried. */
  onTry?: () => void
}

/**
 * One row in Search's result list. Extracted out of Search.tsx (where this
 * used to be inline JSX inside the results .map()) so it's independently
 * reusable and storyable -- Search.tsx now just supplies the data and the
 * two callbacks.
 */
export default function SearchResultCard({ result: r, installed, busy, onOpenDetail, onInstall, onTry }: Props) {
  const { t, i18n } = useTranslation()

  return (
    <ResultCard
      title={r.name}
      description={r.desc}
      onClick={onOpenDetail}
      headerRight={
        <>
          {r.homepage && (
            <ExternalLink
              href={r.homepage}
              className="btn btn-ghost btn-xs btn-square"
              title={t('search.homepageLink')}
            >
              <ExternalLinkIcon className="size-3.5" />
            </ExternalLink>
          )}
          <ExternalLink
            href={formulaeBrewShUrl(r)}
            className="btn btn-ghost btn-xs btn-square"
            title={t('search.formulaeBrewShLink')}
          >
            <TapIcon className="size-3.5" />
          </ExternalLink>
          <TypeBadge isCask={r.isCask} className="min-w-16 justify-center" />
        </>
      }
      footerLeft={
        <div className="flex items-center gap-2 flex-wrap">
          {r.version && <span className="font-mono text-xs text-(--text-muted)">{r.version}</span>}
          {r.growth > 0 && (
            <span className="badge badge-sm badge-success badge-outline" title={t('discover.growthTooltip')}>
              {t('discover.growth', { percent: r.growth })}
            </span>
          )}
          {r.installs > 0 && (
            <span className="text-xs text-(--text-muted)" title={t('discover.installsTooltip')}>
              {t('discover.installs', { count: formatInstalls(r.installs, i18n.language) })}
            </span>
          )}
          {r.tap && !OFFICIAL_TAPS.has(r.tap.toLowerCase()) && (
            <span
              className="badge badge-sm badge-warning badge-outline gap-1"
              title={t('search.nonStandardTapTooltip')}
            >
              <TapIcon className="size-3" />
              {r.tap}
            </span>
          )}
          {r.deprecated && (
            <span className="badge badge-sm badge-error badge-outline gap-1">
              <BadgeBrokenIcon className="size-3" />
              {t('common.badgeDeprecated')}
            </span>
          )}
          {r.disabled && <span className="badge badge-sm badge-error gap-1">{t('common.badgeDisabled')}</span>}
          {r.isCask && r.autoUpdates && (
            <span className="badge badge-sm badge-ghost">{t('common.badgeAutoUpdates')}</span>
          )}
        </div>
      }
      footerRight={
        <div className="flex items-center gap-2 shrink-0">
          {onTry && !r.isCask && !(r.disabled && !installed) && (
            <button
              type="button"
              className="btn btn-xs btn-ghost"
              title={t('tryTool.tryItTitle', { name: r.name })}
              onClick={(e) => {
                e.stopPropagation()
                onTry()
              }}
            >
              <BeakerIcon className="size-3.5" />
              {t('tryTool.tryIt')}
            </button>
          )}
          {installed ? (
            <span className="badge badge-sm badge-success badge-outline shrink-0 gap-1">
              <BadgeInstalledIcon className="size-3" />
              {t('common.badgeInstalled')}
            </span>
          ) : (
            <button
              type="button"
              className="btn btn-xs btn-primary shrink-0"
              disabled={busy}
              onClick={(e) => {
                e.stopPropagation()
                onInstall()
              }}
            >
              {busy ? <span className="loading loading-spinner loading-xs" /> : <DownloadIcon className="size-3.5" />}
              {t('common.install')}
            </button>
          )}
        </div>
      }
    />
  )
}
