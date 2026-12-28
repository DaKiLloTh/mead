/** What the Try it panel shows, apart from the panel itself. */

/** A line of output, sent as a try:output event. */
export interface TryOutput {
  id: string
  line: string
  stream: 'stdout' | 'stderr'
}

/** How a try ended, sent as a try:done event. */
export interface TryDone {
  id: string
  success: boolean
  exitCode: number
  error?: string
  wasInstalled: boolean
  timedOut?: boolean
  truncated?: boolean
  stopped?: boolean
  dryRun?: boolean
}

/** The most lines kept on screen, so a chatty command can't slow the panel. */
export const MAX_LINES = 2000

/** What the panel starts with. */
export const DEFAULT_ARGS = '--help'

/** Adds lines to what is shown, dropping the oldest past MAX_LINES. */
export function appendLines<T>(lines: T[], line: T): T[] {
  const next = lines.length >= MAX_LINES ? lines.slice(lines.length - MAX_LINES + 1) : lines.slice()
  next.push(line)
  return next
}

/** A new id for a try, which the panel gives to Go so it can listen before it starts. */
export function newTryId(): string {
  const bytes = new Uint8Array(12)
  crypto.getRandomValues(bytes)
  return 'try-' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** The ways a finished try is described. */
export type Outcome = 'ok' | 'failed' | 'notFound' | 'timedOut' | 'tooMuch' | 'stopped' | 'dryRun'

/**
 * Sorts out how a try ended. Exit code 127 is what a shell gives for a command
 * it can't find, which usually means the program has a different name than the
 * formula (ripgrep provides rg).
 */
export function outcomeOf(d: TryDone): Outcome {
  if (d.dryRun) return 'dryRun'
  if (d.timedOut) return 'timedOut'
  if (d.truncated) return 'tooMuch'
  if (d.stopped) return 'stopped'
  if (d.success) return 'ok'
  return d.exitCode === 127 ? 'notFound' : 'failed'
}
