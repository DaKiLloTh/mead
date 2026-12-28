import { signal } from '@preact/signals'
import { api, type TrustList } from '../lib/api'

export interface TrustState {
  /** What Homebrew trusts, or null before the first read. */
  list: TrustList | null
  loading: boolean
  error: string | null
}

/** Everything Homebrew has been told to trust, shared by the Trust tab and the untrusted notice. */
export const trustSignal = signal<TrustState>({ list: null, loading: true, error: null })

/** Reads the trust list again. Never rejects: a failure lands in `error`, and the last list stays. */
export async function loadTrust(): Promise<void> {
  trustSignal.value = { ...trustSignal.peek(), loading: true, error: null }
  try {
    trustSignal.value = { list: (await api.listTrust()) ?? null, loading: false, error: null }
  } catch (e) {
    trustSignal.value = { ...trustSignal.peek(), loading: false, error: String(e) }
  }
}
