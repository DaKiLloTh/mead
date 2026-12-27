import type { CustomAgent } from './api'

// Helpers for the "Add an assistant" form (docs/assistant.md): the form keeps arguments and
// environment variables as text and turns them into what the Go side stores.

/** Splits a line of arguments at spaces. Double or single quotes keep a space in one argument. */
export function parseArgs(text: string): string[] {
  const out: string[] = []
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g
  for (const m of text.matchAll(re)) out.push(m[1] ?? m[2] ?? m[3])
  return out
}

/** The reverse of parseArgs, quoting the arguments that hold a space. */
export function argsToText(args: readonly string[]): string {
  return args.map((a) => (/\s/.test(a) ? (a.includes('"') ? `'${a}'` : `"${a}"`) : a)).join(' ')
}

export interface ParsedEnv {
  env: Record<string, string>
  /** The first line that isn't NAME=value, 1-based. */
  badLine?: number
}

/** Reads one NAME=value per line. Blank lines are skipped. */
export function parseEnv(text: string): ParsedEnv {
  const env: Record<string, string> = {}
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line) continue
    const eq = line.indexOf('=')
    const name = eq < 0 ? '' : line.slice(0, eq).trim()
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return { env, badLine: i + 1 }
    env[name] = line.slice(eq + 1)
  }
  return { env }
}

export function envToText(env: Record<string, string | undefined>): string {
  return Object.entries(env)
    .map(([k, v]) => `${k}=${v ?? ''}`)
    .join('\n')
}

/** What the form holds, as the Go side wants it. Returns null when the env text has a bad line. */
export function toCustomAgent(f: { id: string; name: string; command: string; args: string; env: string }): {
  agent: CustomAgent
  badEnvLine?: number
} {
  const { env, badLine } = parseEnv(f.env)
  return {
    agent: { id: f.id, name: f.name.trim(), command: f.command.trim(), args: parseArgs(f.args), env },
    badEnvLine: badLine,
  }
}

/** Translation keys for each reason a check can fail or warn about. */
export const checkReasonKey: Record<string, string> = {
  notfound: 'settings.chatCheckNotfound',
  notexecutable: 'settings.chatCheckNotexecutable',
  notacp: 'settings.chatCheckNotacp',
  signin: 'settings.chatCheckSignin',
  timeout: 'settings.chatCheckTimeout',
}
