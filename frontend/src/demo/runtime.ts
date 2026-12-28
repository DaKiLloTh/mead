// Stands in for @wailsio/runtime in the website demo (vite.demo.config.ts aliases it). The real runtime
// carries the transport that talks to the Go backend. This one only has what the app imports, and it
// answers every call from the fake backend in this folder. Nothing here touches the network.
import { callFake } from './backend'

export type CancellablePromise<T> = Promise<T>
export const CancellablePromise = Promise

export const Call = {
  /** The generated bindings call a Go method by the hash of its name. */
  ByID: (id: number, ...args: unknown[]): Promise<unknown> => callFake(id, args),
}

export const Create = { Events: {} as Record<string, unknown> }

type Listener = (event: { name: string; data: unknown; sender?: string }) => void
const listeners = new Map<string, Set<Listener>>()

export const Events = {
  On(name: string, cb: Listener) {
    const set = listeners.get(name) ?? new Set()
    set.add(cb)
    listeners.set(name, set)
    return () => {
      set.delete(cb)
    }
  },
  async Emit(name: string, data?: unknown) {
    emitEvent(name, data)
    return false
  },
}

/** Delivers an event to the app, the way Go would. */
export function emitEvent(name: string, data: unknown) {
  for (const cb of listeners.get(name) ?? []) cb({ name, data, sender: 'demo-backend' })
}

export const Window = {
  IsFullscreen: async () => false,
  Name: async () => 'main',
  SetTitle: async (_title?: string) => {},
  Close: async () => {},
  Get: (_name?: string) => ({ Close: async () => {}, Focus: async () => {} }),
}

export const Browser = {
  // A demo opens nothing: a link in it goes nowhere.
  OpenURL: async (_url: string) => {},
}
