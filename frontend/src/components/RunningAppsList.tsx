import { useTranslation } from 'react-i18next'
import type { RunningApp } from '../lib/api'
import PackageIcon from './PackageIcon'

interface Props {
  apps: RunningApp[]
}

/** The apps that are open right now, each with its icon and an "Open" status. */
export default function RunningAppsList({ apps }: Props) {
  const { t } = useTranslation()
  return (
    <ul
      aria-label={t('runningApps.listLabel')}
      data-guide="running-apps-list"
      tabIndex={0}
      className="my-2 max-h-48 overflow-y-auto rounded-box border border-base-300 bg-base-200 divide-y divide-base-300"
    >
      {apps.map((app) => (
        <li key={app.path} className="flex items-center gap-2 px-3 py-2 text-sm">
          <PackageIcon name={app.cask} isCask className="size-6" />
          <span className="min-w-0 flex-1 font-medium wrap-anywhere" title={app.path}>
            {app.name}
          </span>
          <span className="badge badge-success badge-soft badge-sm shrink-0 whitespace-nowrap">
            <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
            {t('runningApps.open')}
          </span>
        </li>
      ))}
    </ul>
  )
}
