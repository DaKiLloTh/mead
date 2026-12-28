import { api } from './api'

/** Copies text. The app copies natively; a browser (the server build) has its own clipboard. */
export async function copyToClipboard(text: string): Promise<boolean> {
  return (
    (await api.copyText(text).catch(() => false)) ||
    (await navigator.clipboard?.writeText(text).then(
      () => true,
      () => false
    )) ||
    false
  )
}
