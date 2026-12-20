import { setTransport } from '@wailsio/runtime'

export type Backend = Record<string, (...args: never[]) => unknown>

const CALL = 0 // the runtime's object for calling a bound Go method

// Wails calls a method by the FNV-1a hash of its full name.
function methodID(name: string): number {
  let hash = 0x811c9dc5
  for (const byte of new TextEncoder().encode(name)) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0
  return hash
}

/**
 * Answers the frontend's calls to Go from `backend`, keyed by method such as
 * 'app.App.GetInfo'. Replaces whatever was installed before. Runtime calls
 * such as opening a link do nothing.
 */
export function installBackend(backend: Backend) {
  const methods = new Map(Object.entries(backend).map(([name, fn]) => [methodID(`mead/internal/${name}`), fn]))
  setTransport({
    call: async (object: number, _method: number, _window: string, args: { methodID: number; args: never[] }) => {
      if (object !== CALL) return undefined
      const fn = methods.get(args.methodID)
      if (!fn) console.warn(`No mock for the Go method with ID ${args.methodID}`)
      return fn?.(...args.args)
    },
  })
}
