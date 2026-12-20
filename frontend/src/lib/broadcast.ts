import { Events } from '@wailsio/runtime'
import { capabilitiesSignal } from '../context/CapabilitiesSignal'

/** A change mead's other windows need to know about. */
export type WindowChange =
  { type: 'refresh' } | { type: 'userData' } | { type: 'language'; value: string } | { type: 'textSize'; value: string }

export const WINDOW_CHANGE = 'window:change'

/** Tells mead's other windows, where there can be any. windowSync.ts receives it. */
export function broadcast(change: WindowChange) {
  if (!capabilitiesSignal.value.caps?.hasSeparateWindows) return
  Events.Emit(WINDOW_CHANGE, change).catch((e) => {
    console.error("Failed to tell mead's other windows:", e)
  })
}
