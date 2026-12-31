import { useSignal } from '@preact/signals'
import type { ComponentChildren } from 'preact'
import { useId } from 'preact/hooks'
import { useTranslation } from 'react-i18next'
import { InfoIcon } from './Icons'

/**
 * A longer explanation, closed until asked for. `about` names what it explains, for screen readers. The text
 * stays in the page while closed.
 */
export function InfoDisclosure({ about, children }: { about: string; children: ComponentChildren }) {
  const { t } = useTranslation()
  const id = useId()
  const open = useSignal(false)
  return (
    <div>
      <button
        type="button"
        data-settings-info
        className="btn btn-ghost btn-xs -ml-2 gap-1 font-normal text-(--text-muted)"
        aria-expanded={open.value}
        aria-controls={id}
        aria-label={`${t('settings.moreInfo')}: ${about}`}
        onClick={() => (open.value = !open.value)}
      >
        <InfoIcon className="size-3.5" aria-hidden="true" />
        {t('settings.moreInfo')}
      </button>
      <div id={id} hidden={!open.value} className="space-y-2 pt-1 text-sm text-base-content/70">
        {children}
      </div>
    </div>
  )
}

interface Props {
  /** The guide id (internal/uimap/uimap.json), which search and deep links use too. */
  guide: string
  title: string
  /** At most one short line. */
  help?: ComponentChildren
  /** Anything longer, behind the info button. */
  info?: ComponentChildren
  children?: ComponentChildren
}

/** One section of Settings: a heading, a line of help and its controls. */
export default function SettingCard({ guide, title, help, info, children }: Props) {
  return (
    <div className="card card-border bg-base-200 shadow-card">
      <div data-guide={guide} className="card-body">
        <h2 className="card-title text-[15px] font-semibold">{title}</h2>
        {help && <p className="text-sm text-base-content/70">{help}</p>}
        {info && <InfoDisclosure about={title}>{info}</InfoDisclosure>}
        {children}
      </div>
    </div>
  )
}
