/**
 * What a window shows. The main one has everything; the others show one thing.
 * run is a command for the main one to start with (see AppMenu).
 */
export type WindowView =
  { kind: 'main'; run?: string } | { kind: 'settings' } | { kind: 'package'; name: string; isCask: boolean }

/** Reads what Go put in the window's address (see internal/app/windows.go). */
export function parseWindow(search: string): WindowView {
  const query = new URLSearchParams(search)
  const name = query.get('name')
  switch (query.get('window')) {
    case 'settings':
      return { kind: 'settings' }
    case 'package':
      return name ? { kind: 'package', name, isCask: query.has('cask') } : { kind: 'main' }
    default:
      return { kind: 'main', run: query.get('run') ?? undefined }
  }
}

export const thisWindow: WindowView = parseWindow(globalThis.location?.search ?? '')
