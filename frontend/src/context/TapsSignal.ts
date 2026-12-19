import { computed, signal } from '@preact/signals'
import { api, type Tap } from '../lib/api'

export interface TapsState {
  taps: Tap[]
  loading: boolean
  error: string | null
}

/** Installed taps, shared by the Taps view and everywhere that offers to trust one. */
export const tapsSignal = signal<TapsState>({ taps: [], loading: true, error: null })

/** Names of the taps Homebrew won't load packages from yet. */
export const untrustedTaps = computed(() =>
  tapsSignal.value.taps.filter((tap) => tap.trust === 'untrusted').map((tap) => tap.name)
)

/** Fetches the taps again. Never rejects: a failure lands in `error`. */
export async function loadTaps(): Promise<void> {
  tapsSignal.value = { ...tapsSignal.peek(), loading: true, error: null }
  try {
    tapsSignal.value = { taps: (await api.taps()) ?? [], loading: false, error: null }
  } catch (e) {
    tapsSignal.value = { ...tapsSignal.peek(), loading: false, error: String(e) }
  }
}
