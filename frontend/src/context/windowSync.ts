import { effect } from '@preact/signals'
import { Events, Window } from '@wailsio/runtime'
import i18n, { languageSignal } from '../i18n'
import { broadcast, WINDOW_CHANGE, type WindowChange } from '../lib/broadcast'
import { refreshHere } from './RefreshSignal'
import { parseTextSize, textSizeSignal } from './TextSizeSignal'
import { loadUserData } from './UserDataContext'

let started = false

/**
 * Keeps mead's windows in step. Each loads the page separately, so a change made
 * in one has to be sent to the others. Called once by every window on mount.
 */
export async function startWindowSync() {
  if (started) return
  started = true

  // What the other windows already have, so a change that came from one isn't
  // sent straight back.
  let language = languageSignal.peek()
  let textSize = textSizeSignal.peek()
  effect(() => {
    if (languageSignal.value === language) return
    language = languageSignal.value
    broadcast({ type: 'language', value: language })
  })
  effect(() => {
    if (textSizeSignal.value === textSize) return
    textSize = textSizeSignal.value
    broadcast({ type: 'textSize', value: textSize })
  })

  const name = await Window.Name()
  Events.On(WINDOW_CHANGE, (event) => {
    if (event.sender === name) return
    const change = event.data as WindowChange
    switch (change.type) {
      case 'refresh':
        refreshHere()
        break
      case 'userData':
        void loadUserData()
        break
      case 'language':
        language = change.value
        void i18n.changeLanguage(language)
        break
      case 'textSize':
        textSize = parseTextSize(change.value)
        textSizeSignal.value = textSize
        break
    }
  })
}
