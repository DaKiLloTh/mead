// The demo's Try it: the same command the real app would run (a port of internal/trytool's Build, SplitArgs
// and Quote), and made-up output for it. Nothing runs, because a web page can't run a program.
import { emitEvent } from './runtime'

const SANDBOX = '<temporary folder>'
const commandPattern = /^[A-Za-z0-9][A-Za-z0-9._+-]*$/
const namePattern = /^[A-Za-z0-9][A-Za-z0-9@+._/-]*$/

// Formulae whose program has another name (the real list is internal/trytool/commands.go).
const known: Record<string, string> = {
  ripgrep: 'rg',
  httpie: 'http',
  the_silver_searcher: 'ag',
  'git-delta': 'delta',
  neovim: 'nvim',
  python: 'python3',
}

export function defaultCommand(formula: string): string {
  let name = formula.slice(formula.lastIndexOf('/') + 1)
  const at = name.indexOf('@')
  if (name in known) return known[name]
  if (at > 0) name = name.slice(0, at)
  return known[name] ?? name
}

/** Splits what was typed into arguments the way a terminal would: quotes group, a backslash keeps a character. */
export function splitArgs(line: string): string[] {
  const args: string[] = []
  let cur = ''
  let inWord = false
  let quote = ''
  let escaped = false
  for (const ch of line) {
    if (escaped) {
      cur += ch
      escaped = false
    } else if (ch === '\\' && quote !== "'") {
      escaped = inWord = true
    } else if (quote) {
      if (ch === quote) quote = ''
      else cur += ch
    } else if (ch === "'" || ch === '"') {
      quote = ch
      inWord = true
    } else if (ch === ' ' || ch === '\t') {
      if (inWord) {
        args.push(cur)
        cur = ''
        inWord = false
      }
    } else {
      cur += ch
      inWord = true
    }
  }
  if (quote) throw new Error("a quote isn't closed")
  if (escaped) throw new Error('the line ends with a backslash')
  if (inWord) args.push(cur)
  return args
}

const quoteWord = (w: string) =>
  w !== '' && /^[A-Za-z0-9\-_.,:/=+@%]+$/.test(w) ? w : `'${w.replaceAll("'", `'\\''`)}'`

export function plan(name: string, command: string, argLine: string, allowNetwork: boolean) {
  if (!namePattern.test(name) || name.includes('..') || name.includes('//') || name.endsWith('/'))
    throw new Error(`invalid package name: "${name}"`)
  const cmd = command || defaultCommand(name)
  if (!commandPattern.test(cmd))
    throw new Error(`"${cmd}" isn't a command name. Give a name such as rg, without a path`)
  const args = splitArgs(argLine || '')
  if (args.length > 64) throw new Error(`that's ${args.length} arguments. Use up to 64`)
  if (args.some((a) => a.length > 4096)) throw new Error('an argument is too long')
  if (args.some((a) => /[\0\r\n]/.test(a))) throw new Error("arguments can't contain line breaks or null characters")
  const argv = [
    'exec',
    `--formulae=${name}`,
    `--sandbox=${SANDBOX}`,
    ...(allowNetwork ? [] : ['--deny-network']),
    '--',
    cmd,
    ...args,
  ]
  return {
    formula: name,
    command: cmd,
    args,
    argv,
    display: ['brew', ...argv].map(quoteWord).join(' '),
    sandboxed: true,
    denyNetwork: !allowNetwork,
  }
}

/** The programs a formula provides, as the real app reads them from its bin folder when it is installed. */
export function commands(name: string, installed: boolean) {
  const def = defaultCommand(name)
  const base = name.slice(name.lastIndexOf('/') + 1)
  const guessed = !(base in known) && !installed
  return { commands: installed ? [def] : [], default: def, guessed }
}

/**
 * The commands an installed formula put in its bin, as the demo shows them. It has one, linked into the
 * PATH. Typing it in Terminal can't be done from a web page, so that button does nothing here.
 */
export function formulaCommands(name: string, installed: boolean) {
  const def = defaultCommand(name)
  return {
    installed,
    commands: installed ? [{ name: def, path: `/opt/homebrew/opt/${name}/bin/${def}`, onPath: true, line: def }] : [],
    kegOnly: false,
    isService: false,
  }
}

function outputFor(command: string, args: string[], version: string): string[] {
  if (args.includes('--version') || args.includes('-V') || args.includes('-v')) return [`${command} ${version}`]
  if (args.length === 0 || args.includes('--help') || args.includes('-h'))
    return [
      `${command} ${version}`,
      '',
      `Usage: ${command} [OPTIONS] [ARGS]...`,
      '',
      'Options:',
      '  -h, --help       Print help',
      '  -V, --version    Print version',
      '',
      '(Made-up output. This demo runs nothing.)',
    ]
  return [`${command}: made-up output for ${args.map(quoteWord).join(' ')}`, '(This demo runs nothing.)']
}

let current: { id: string; timers: ReturnType<typeof setTimeout>[]; installed: boolean } | null = null

/** Starts a pretend try: output a line at a time, then done. Throws what the real app would for a bad command. */
export function run(
  id: string,
  name: string,
  command: string,
  argLine: string,
  allowNetwork: boolean,
  info: { installed: boolean; version: string }
) {
  const p = plan(name, command, argLine, allowNetwork)
  if (current) throw new Error('a try is already running. Close it first')
  const lines = [
    ...(info.installed
      ? []
      : [`==> Installing ${name}`, `==> Pouring ${name}--${info.version}.arm64_tahoe.bottle.tar.gz`]),
    ...outputFor(p.command, p.args, info.version),
  ]
  const me = { id, timers: [] as ReturnType<typeof setTimeout>[], installed: info.installed }
  current = me
  lines.forEach((line, i) => {
    me.timers.push(setTimeout(() => emitEvent('try:output', { id, line, stream: 'stdout' }), 150 + i * 120))
  })
  me.timers.push(
    setTimeout(
      () => {
        current = null
        emitEvent('try:done', { id, success: true, exitCode: 0, wasInstalled: info.installed })
      },
      150 + lines.length * 120 + 100
    )
  )
}

/** Stops the pretend try with this id. */
export function cancel(id: string): boolean {
  if (!current || current.id !== id) return false
  current.timers.forEach(clearTimeout)
  const wasInstalled = current.installed
  current = null
  emitEvent('try:done', { id, success: false, exitCode: -1, error: 'Stopped.', stopped: true, wasInstalled })
  return true
}
