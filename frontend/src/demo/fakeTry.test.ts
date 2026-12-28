import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cancel, commands, defaultCommand, formulaCommands, plan, run, splitArgs } from './fakeTry'
import { emitEvent } from './runtime'

vi.mock('./runtime', () => ({ emitEvent: vi.fn() }))

describe('the command shown', () => {
  it('is the exact command, with the program the formula provides', () => {
    const p = plan('ripgrep', '', '--version "two words"', false)
    expect(p.command).toBe('rg')
    expect(p.display).toBe(
      "brew exec --formulae=ripgrep '--sandbox=<temporary folder>' --deny-network -- rg --version 'two words'"
    )
    expect(p.args).toEqual(['--version', 'two words'])
    expect(p.denyNetwork).toBe(true)
  })

  it('follows the fields: command, arguments and the network box', () => {
    expect(plan('ripgrep', 'rg', '--help', false).display).toContain('-- rg --help')
    expect(plan('ripgrep', 'rg', '', true).display).not.toContain('--deny-network')
    expect(plan('jq', '', '', false).display).toMatch(/-- jq$/)
  })

  it('refuses what the real app refuses', () => {
    expect(() => plan('jq', './evil', '', false)).toThrow(/isn't a command name/)
    expect(() => plan('--evil', '', '', false)).toThrow(/invalid package name/)
    expect(() => plan('jq', '', 'a\nb', false)).toThrow(/line breaks/)
    expect(() => plan('jq', '', "'open", false)).toThrow(/quote/)
    expect(() => plan('jq', '', 'x\\', false)).toThrow(/backslash/)
  })
})

describe('defaults and splitting', () => {
  it('knows programs named differently', () => {
    expect(defaultCommand('httpie')).toBe('http')
    expect(defaultCommand('python@3.13')).toBe('python3')
    expect(defaultCommand('user/tap/foo@1')).toBe('foo')
    expect(commands('ripgrep', true)).toEqual({ commands: ['rg'], default: 'rg', guessed: false })
    expect(commands('mystery', false).guessed).toBe(true)
  })

  it('splits like a terminal, with nothing else', () => {
    expect(splitArgs(`a  'b c' "d e" f\\ g`)).toEqual(['a', 'b c', 'd e', 'f g'])
    expect(splitArgs('$HOME *')).toEqual(['$HOME', '*'])
  })
})

describe('a pretend try', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.mocked(emitEvent).mockClear()
  })
  afterEach(() => {
    cancel('try-aaaaaaaa')
    vi.useRealTimers()
  })

  it('prints output and then ends', () => {
    run('try-aaaaaaaa', 'ripgrep', '', '--version', false, { installed: true, version: '14.1.1' })
    vi.runAllTimers()
    const calls = vi.mocked(emitEvent).mock.calls
    expect(calls[0]).toEqual(['try:output', { id: 'try-aaaaaaaa', line: 'rg 14.1.1', stream: 'stdout' }])
    expect(calls.at(-1)).toEqual(['try:done', { id: 'try-aaaaaaaa', success: true, exitCode: 0, wasInstalled: true }])
  })

  it('says it installed a formula that was not installed', () => {
    run('try-aaaaaaaa', 'btop', '', '--help', false, { installed: false, version: '1.4.3' })
    vi.runAllTimers()
    const lines = vi
      .mocked(emitEvent)
      .mock.calls.filter((c) => c[0] === 'try:output')
      .map((c) => (c[1] as { line: string }).line)
    expect(lines[0]).toBe('==> Installing btop')
    expect(lines.some((l) => l.startsWith('Usage: btop'))).toBe(true)
    expect(vi.mocked(emitEvent).mock.calls.at(-1)?.[1]).toMatchObject({ wasInstalled: false })
  })

  it('runs one at a time and Stop ends it as stopped', () => {
    run('try-aaaaaaaa', 'jq', '', '', false, { installed: true, version: '1.7' })
    expect(() => run('try-bbbbbbbb', 'jq', '', '', false, { installed: true, version: '1.7' })).toThrow(
      /already running/
    )
    expect(cancel('someone-else')).toBe(false)
    expect(cancel('try-aaaaaaaa')).toBe(true)
    vi.runAllTimers()
    const done = vi.mocked(emitEvent).mock.calls.filter((c) => c[0] === 'try:done')
    expect(done).toHaveLength(1)
    expect(done[0][1]).toMatchObject({ stopped: true, success: false })
  })
})

describe('the commands an installed formula has', () => {
  it('lists the one program, on the PATH', () => {
    expect(formulaCommands('ripgrep', true)).toEqual({
      installed: true,
      commands: [{ name: 'rg', path: '/opt/homebrew/opt/ripgrep/bin/rg', onPath: true, line: 'rg' }],
      kegOnly: false,
      isService: false,
    })
  })

  it('lists none for one that is not installed', () => {
    expect(formulaCommands('ripgrep', false).commands).toEqual([])
  })
})
