import { useSignal } from '@preact/signals'

/** The rows of a list that have a change under way, by key. */
export interface RowBusy {
  /** Whether a change to this row is queued or running. */
  has: (key: string) => boolean
  /**
   * Marks the row busy until work settles. Rows are tracked one by one: with
   * jobs waiting in a queue, finishing one row's change leaves the others busy.
   */
  track: <T>(key: string, work: () => Promise<T>) => Promise<T>
}

/** Busy keys for a view whose rows can each have a change queued or running. */
export function useRowBusy(): RowBusy {
  // One entry per change, so two changes to the same row end separately.
  const keys = useSignal<string[]>([])
  return {
    has: (key) => keys.value.includes(key),
    track: async (key, work) => {
      keys.value = [...keys.peek(), key]
      try {
        return await work()
      } finally {
        const at = keys.peek().indexOf(key)
        keys.value = keys.peek().filter((_, i) => i !== at)
      }
    },
  }
}
