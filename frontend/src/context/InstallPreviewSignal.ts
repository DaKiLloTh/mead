import { signal } from '@preact/signals'
import { api, type InstallPreview } from '../lib/api'

interface PendingInstall {
  name: string
  isCask: boolean
  resolve: (ok: boolean) => void
}

/** The install that's waiting for a yes, drawn by <InstallPreviewDialog /> in App. */
export const pendingInstall = signal<PendingInstall | null>(null)

/**
 * Opens the install preview for a package and resolves true when the person
 * presses Install, false when they cancel. A second call answers the first
 * with false.
 */
export function confirmInstall(name: string, isCask: boolean): Promise<boolean> {
  pendingInstall.peek()?.resolve(false)
  return new Promise<boolean>((resolve) => {
    pendingInstall.value = { name, isCask, resolve }
  })
}

/** Answers the open install preview. */
export function answerInstall(ok: boolean) {
  const open = pendingInstall.peek()
  pendingInstall.value = null
  open?.resolve(ok)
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
