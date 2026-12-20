import { Events } from '@wailsio/runtime'
import { capabilitiesSignal } from '../context/CapabilitiesSignal'
import { api, type MenuItem } from './api'

export interface ContextMenuAction {
  label: string
  run: () => void
  disabled?: boolean
}

// Only one menu can be open, so a new one replaces the last one's actions.
let actions: ContextMenuAction[] = []
let listening = false

/**
 * Opens a native right-click menu where the pointer is. Does nothing where
 * there are no native menus, which leaves the page's usual behaviour.
 */
export function showContextMenu(event: MouseEvent, next: ContextMenuAction[]) {
  if (!capabilitiesSignal.value.caps?.hasNativeMenus) return
  event.preventDefault()
  if (!listening) {
    listening = true
    Events.On('menu:context', (e) => actions[Number(e.data)]?.run())
  }
  actions = next
  const items: MenuItem[] = next.map((a, i) => ({ id: String(i), label: a.label, disabled: a.disabled }))
  api.showContextMenu(items, event.clientX, event.clientY).catch((e) => {
    console.error('Failed to open the menu:', e)
  })
}
