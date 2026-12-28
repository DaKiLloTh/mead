import { signal } from '@preact/signals'

/**
 * A request to show a view, from somewhere that is not the sidebar: the assistant's ui_open_view and
 * the guide tour. App follows it with the same view change the sidebar makes. `n` makes asking for the
 * view already showing a new request.
 */
export const viewRequestSignal = signal<{ view: string; n: number } | null>(null)

let counter = 0
export function requestView(view: string) {
  viewRequestSignal.value = { view, n: ++counter }
}
