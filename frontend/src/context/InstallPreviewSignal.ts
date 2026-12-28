import { signal } from '@preact/signals'
import { api, type InstallCommand, type InstallPreview } from '../lib/api'

/** What the person agreed to: the brew options they chose, which can be none. */
export interface InstallChoice {
  options: string[]
}

interface PendingInstall {
  name: string
  isCask: boolean
  command: InstallCommand
  resolve: (choice: InstallChoice | null) => void
}

/** The install that's waiting for a yes, drawn by <InstallPreviewDialog /> in App. */
export const pendingInstall = signal<PendingInstall | null>(null)

/**
 * Opens the confirm for installing (with its preview) or reinstalling a
 * package. It resolves with the options chosen when the person presses the
 * button, or null when they cancel. A second call answers the first with null.
 */
export function confirmInstall(
  name: string,
  isCask: boolean,
  command: InstallCommand = 'install'
): Promise<InstallChoice | null> {
  pendingInstall.peek()?.resolve(null)
  return new Promise<InstallChoice | null>((resolve) => {
    pendingInstall.value = { name, isCask, command, resolve }
  })
}

/** Answers the open confirm with the chosen options, or null for no. */
export function answerInstall(choice: InstallChoice | null) {
  const open = pendingInstall.peek()
  pendingInstall.value = null
  open?.resolve(choice)
}

/** How long a preview is reused. The package detail and the install dialog ask for the same one. */
const reuseMs = 2 * 60 * 1000

const cache = new Map<string, { at: number; promise: Promise<InstallPreview> }>()

/**
 * Works out what installing a package would do. A preview asked for again
 * within two minutes is the same one, so opening the install dialog from a
 * package's details doesn't start over. A failed one isn't kept.
 */
export function loadInstallPreview(name: string, isCask: boolean): Promise<InstallPreview> {
  const key = `${isCask ? 'c' : 'f'}:${name}`
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < reuseMs) return hit.promise
  const promise = api.previewInstall(name, isCask)
  cache.set(key, { at: Date.now(), promise })
  promise.catch(() => cache.get(key)?.promise === promise && cache.delete(key))
  return promise
}

/** Forgets every preview, for tests and after something is installed. */
export function forgetInstallPreviews() {
  cache.clear()
}
