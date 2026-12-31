import { useSignal } from '@preact/signals'
import { useId } from 'preact/hooks'
import { useTranslation } from 'react-i18next'
import { searchSettings, type SettingsMatch } from '../lib/settingsSearch'
import { SearchIcon } from './Icons'

interface Props {
  /** Whether the setting with this guide id is in the page. */
  present: (id: string) => boolean
  onChoose: (id: string) => void
}

/** The search over every tab's settings: a text box with a list of matches under it (ARIA combobox). */
export default function SettingsSearch({ present, onChoose }: Props) {
  const { t } = useTranslation()
  const id = useId()
  const query = useSignal('')
  const open = useSignal(false)
  const active = useSignal(0)

  const searching = open.value && query.value.trim() !== ''
  const matches = searching ? searchSettings(query.value, t, present) : []
  const current = Math.min(active.value, matches.length - 1)

  function choose(m: SettingsMatch) {
    query.value = ''
    open.value = false
    onChoose(m.id)
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      open.value = true
      if (matches.length > 0)
        active.value = (current + (e.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length
    } else if (e.key === 'Enter') {
      if (matches[current]) {
        e.preventDefault()
        choose(matches[current])
      }
    } else if (e.key === 'Escape' && query.value !== '') {
      e.preventDefault()
      e.stopPropagation()
      query.value = ''
      open.value = false
    }
  }

  return (
    <div
      className="relative max-w-md"
      onFocusOut={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) open.value = false
      }}
    >
      <label data-guide="settings-search" className="input input-sm w-full">
        <SearchIcon className="size-4 opacity-70" aria-hidden="true" />
        <input
          type="text"
          role="combobox"
          aria-label={t('settings.searchLabel')}
          aria-expanded={matches.length > 0}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={matches[current] ? `${id}-${matches[current].id}` : undefined}
          autocomplete="off"
          spellcheck={false}
          placeholder={t('settings.searchLabel')}
          value={query.value}
          onInput={(e) => {
            query.value = e.currentTarget.value
            open.value = true
            active.value = 0
          }}
          onKeyDown={onKeyDown}
        />
      </label>
      <ul
        id={`${id}-list`}
        role="listbox"
        aria-label={t('settings.searchResults')}
        hidden={matches.length === 0}
        className="absolute inset-x-0 z-20 mt-1 max-h-80 overflow-y-auto rounded-box border border-base-300 bg-surface-hi p-1 shadow-card"
      >
        {matches.map((m, i) => (
          <li
            key={m.id}
            id={`${id}-${m.id}`}
            role="option"
            aria-selected={i === current}
            className={`flex cursor-pointer items-center justify-between gap-3 rounded-field px-3 py-1.5 text-sm ${i === current ? 'nav-active' : ''}`}
            // Keeps the focus in the box, so the list is still there for the click.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(m)}
          >
            <span>{m.title}</span>
            <span className={`text-xs ${i === current ? '' : 'text-(--text-muted)'}`}>
              {t(`settings.tabs.${m.tab}`)}
            </span>
          </li>
        ))}
      </ul>
      <p role="status" className={searching && matches.length === 0 ? 'mt-1 text-sm text-(--text-muted)' : 'sr-only'}>
        {searching &&
          (matches.length === 0 ? t('settings.searchNone') : t('settings.searchCount', { number: matches.length }))}
      </p>
    </div>
  )
}
