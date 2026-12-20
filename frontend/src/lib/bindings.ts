/**
 * A binding's type without the nulls Wails adds to every list and map, because
 * Go can't rule out a nil one. Single values that can be null keep theirs.
 */
export type Plain<T> = [Extract<T, readonly unknown[]>] extends [never]
  ? T extends object
    ? { [K in keyof T]: Plain<T[K]> }
    : T
  : Plain<Extract<T, readonly unknown[]>[number]>[]

// A Go method that returns a pointer returns it or an error, never nil.
type Adapted<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => PromiseLike<infer R>
    ? (...args: A) => Promise<Exclude<Plain<R>, null>>
    : never
}

/**
 * Wraps the generated bindings so a failed call rejects with the Go error's
 * text, which is what the views show. Wails rejects with an Error object.
 */
export function adapt<T extends object>(bindings: T): Adapted<T> {
  const call =
    (fn: (...args: unknown[]) => PromiseLike<unknown>) =>
    async (...args: unknown[]) => {
      try {
        return await fn(...args)
      } catch (e) {
        throw e instanceof Error ? e.message : e
      }
    }
  return Object.fromEntries(Object.entries(bindings).map(([name, fn]) => [name, call(fn)])) as Adapted<T>
}
