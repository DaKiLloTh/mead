// What "Ask Meadow" sends about a failed job: its title, how it ended and the last lines it printed. The Go
// side cleans every line again before it goes to the agent (credentials, control characters), so this only
// keeps the size down.

const MAX_LINES = 25
const MAX_LINE = 160
// eslint-disable-next-line no-control-regex
const ESCAPES = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g

export interface JobLike {
  title: string
  status: string
  exitCode?: number
  error?: string
  lines: { text: string }[]
}

export function failedJobDetail(job: JobLike): string {
  const lines = job.lines
    .map((l) => l.text.replace(ESCAPES, '').trimEnd())
    .filter((l) => l.trim() !== '')
    .map((l) => (l.length > MAX_LINE ? `${l.slice(0, MAX_LINE)}…` : l))
  const shown = lines.slice(-MAX_LINES)
  const head = [`failed job: ${job.title}`, `exit code: ${job.exitCode ?? 'unknown'}`]
  if (job.error) head.push(`error: ${job.error.slice(0, MAX_LINE)}`)
  head.push(lines.length > shown.length ? `last ${shown.length} lines of output:` : 'output:')
  return [...head, ...shown].join('\n')
}
