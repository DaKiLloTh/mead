import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import { useSignalRef } from '@preact/signals/utils'
import { useId } from 'preact/hooks'
import { useTranslation } from 'react-i18next'
import {
  houseRulesErrorSignal,
  houseRulesFocusSignal,
  houseRulesSignal,
  loadHouseRules,
  saveHouseRules,
} from '../context/HouseRulesSignal'
import { ASSISTANT_NAME } from '../lib/assistantName'
import ErrorAlert from './ErrorAlert'

const SUGGESTIONS = ['houseRulesSuggestion1', 'houseRulesSuggestion2', 'houseRulesSuggestion3', 'houseRulesSuggestion4']

/**
 * Meadow's house rules in Settings: a short list of the user's preferences (docs/assistant.md). Shipped
 * suggestions are added with one click and never pre-filled. The rules can only restrict: nothing here
 * changes what an assistant may do, and the text says so.
 */
export default function HouseRules() {
  const { t } = useTranslation()
  const id = useId()
  const sectionEl = useSignalRef<HTMLDivElement | null>(null)
  const addEl = useSignalRef<HTMLInputElement | null>(null)
  const editEl = useSignalRef<HTMLInputElement | null>(null)
  const draft = useSignal('')
  /** The rule being edited, by position, or null. */
  const editing = useSignal<number | null>(null)
  const editText = useSignal('')
  const busy = useSignal(false)

  useSignalEffect(() => untracked(() => void loadHouseRules()))

  // The link in the chat asks for the rules to be brought into view.
  useSignalEffect(() => {
    const n = houseRulesFocusSignal.value
    untracked(() => {
      if (n === 0) return
      sectionEl.peek()?.scrollIntoView({ block: 'start' })
      sectionEl.peek()?.focus()
    })
  })

  // An edit box takes focus when it opens.
  useSignalEffect(() => {
    const el = editEl.value
    if (el) untracked(() => el.focus())
  })

  const h = houseRulesSignal.value
  const full = h.rules.length >= h.maxRules
  const error = houseRulesErrorSignal.value

  async function save(rules: string[], on = h.on) {
    busy.value = true
    const ok = await saveHouseRules(rules, on)
    busy.value = false
    return ok
  }

  /** fromBox is false for a suggestion, which leaves what is typed in the box alone. */
  async function add(text: string, fromBox = true) {
    const rule = text.trim()
    if (!rule || full || busy.value) return
    if ((await save([...h.rules, rule])) && fromBox) {
      draft.value = ''
      addEl.peek()?.focus()
    }
  }

  async function remove(i: number) {
    if (await save(h.rules.filter((_, j) => j !== i))) {
      editing.value = null
      addEl.peek()?.focus()
    }
  }

  async function saveEdit() {
    const i = editing.value
    const rule = editText.value.trim()
    if (i === null || !rule || busy.value) return
    if (await save(h.rules.map((r, j) => (j === i ? rule : r)))) editing.value = null
  }

  const left = SUGGESTIONS.filter((k) => !h.rules.includes(t(`settings.${k}`)))

  return (
    <div
      ref={sectionEl}
      tabIndex={-1}
      data-guide="settings-house-rules"
      data-testid="house-rules"
      role="group"
      aria-labelledby={`${id}-title`}
      className="space-y-2 rounded-box border border-base-300 p-3 focus-visible:outline-hidden"
    >
      <h4 id={`${id}-title`} className="text-sm font-semibold">
        {t('settings.houseRulesTitle')}
      </h4>
      <p className="text-sm text-base-content/70">{t('settings.houseRulesIntro', { name: ASSISTANT_NAME })}</p>
      <p className="text-sm text-base-content/70" data-testid="house-rules-privacy">
        {t('settings.houseRulesPrivacy')}
      </p>
      <label className="grid grid-cols-[auto_1fr] items-center gap-x-3 py-1 cursor-pointer w-fit max-w-full">
        <input
          type="checkbox"
          className="toggle toggle-primary toggle-sm"
          checked={h.on}
          disabled={busy.value}
          onChange={(e) => void save(h.rules, e.currentTarget.checked)}
        />
        <span className="text-sm">{t('settings.houseRulesEnabled')}</span>
      </label>

      {h.rules.length === 0 ? (
        <p className="text-sm text-base-content/70" data-testid="house-rules-empty">
          {t('settings.houseRulesEmpty')}
        </p>
      ) : (
        <ul
          className={`divide-y divide-base-300 rounded-box border border-base-300 ${h.on ? '' : 'opacity-60'}`}
          aria-label={t('settings.houseRulesTitle')}
        >
          {h.rules.map((rule, i) => (
            <li key={`${i}-${rule}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 p-2 text-sm">
              {editing.value === i ? (
                <form
                  className="flex min-w-0 flex-1 flex-wrap items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault()
                    void saveEdit()
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.stopPropagation()
                      editing.value = null
                    }
                  }}
                >
                  <input
                    ref={editEl}
                    type="text"
                    className="input input-sm min-w-0 flex-1"
                    aria-label={t('settings.houseRulesEdit')}
                    maxLength={h.maxLength}
                    value={editText.value}
                    onInput={(e) => (editText.value = e.currentTarget.value)}
                  />
                  <button
                    type="submit"
                    className="btn btn-xs btn-primary"
                    disabled={busy.value || !editText.value.trim()}
                  >
                    {t('settings.houseRulesSave')}
                  </button>
                  <button type="button" className="btn btn-xs btn-ghost" onClick={() => (editing.value = null)}>
                    {t('settings.houseRulesCancel')}
                  </button>
                </form>
              ) : (
                <>
                  <span className="min-w-0 flex-1 break-words" data-testid="house-rule">
                    {rule}
                  </span>
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost"
                    aria-label={`${t('settings.houseRulesEdit')}: ${rule}`}
                    onClick={() => {
                      editText.value = rule
                      editing.value = i
                    }}
                  >
                    {t('settings.houseRulesEdit')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost text-error"
                    aria-label={`${t('settings.houseRulesDelete')}: ${rule}`}
                    disabled={busy.value}
                    onClick={() => void remove(i)}
                  >
                    {t('settings.houseRulesDelete')}
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      <p className="text-xs text-base-content/60" data-testid="house-rules-count">
        {t('settings.houseRulesCount', { count: h.rules.length, max: h.maxRules })}
      </p>

      {full ? (
        <p className="text-sm text-base-content/70" data-testid="house-rules-full">
          {t('settings.houseRulesFull', { max: h.maxRules })}
        </p>
      ) : (
        <form
          className="space-y-1"
          onSubmit={(e) => {
            e.preventDefault()
            void add(draft.value)
          }}
        >
          <label htmlFor={`${id}-new`} className="block text-sm">
            {t('settings.houseRulesLabel')}
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id={`${id}-new`}
              ref={addEl}
              type="text"
              className="input input-sm min-w-0 flex-1"
              maxLength={h.maxLength}
              placeholder={t('settings.houseRulesPlaceholder')}
              value={draft.value}
              aria-describedby={`${id}-chars`}
              onInput={(e) => (draft.value = e.currentTarget.value)}
            />
            <button type="submit" className="btn btn-sm" disabled={busy.value || !draft.value.trim()}>
              {t('settings.houseRulesAdd')}
            </button>
          </div>
          <p id={`${id}-chars`} className="text-xs text-base-content/60">
            {t('settings.houseRulesChars', { used: [...draft.value].length, max: h.maxLength })}
          </p>
        </form>
      )}

      {!full && left.length > 0 && (
        <div className="space-y-1" data-testid="house-rules-suggestions">
          <h5 className="text-xs font-medium uppercase text-base-content/60">{t('settings.houseRulesSuggestions')}</h5>
          <ul className="flex flex-col items-start gap-1">
            {left.map((k) => (
              <li key={k}>
                <button
                  type="button"
                  className="btn btn-xs btn-outline h-auto min-h-6 whitespace-normal py-1 text-left font-normal"
                  title={t('settings.houseRulesAddSuggestion')}
                  disabled={busy.value}
                  onClick={() => void add(t(`settings.${k}`), false)}
                >
                  + {t(`settings.${k}`)}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="text-sm text-base-content/70" data-testid="house-rules-hint">
        {t('settings.houseRulesHint')}
      </p>
      {error && <ErrorAlert title={t('settings.houseRulesFailed')} message={error} className="text-sm" bee={false} />}
    </div>
  )
}
