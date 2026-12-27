import { describe, expect, it } from 'vitest'
import { argsToText, checkReasonKey, envToText, parseArgs, parseEnv, toCustomAgent } from './customAssistant'

describe('parseArgs', () => {
  it('splits at spaces and ignores extra ones', () => {
    expect(parseArgs('  --acp   true ')).toEqual(['--acp', 'true'])
    expect(parseArgs('')).toEqual([])
  })
  it('keeps a quoted argument together', () => {
    expect(parseArgs(`--name "My Agent" 'a b'`)).toEqual(['--name', 'My Agent', 'a b'])
    expect(parseArgs('""')).toEqual([''])
  })
  it('round-trips through argsToText', () => {
    const args = ['--acp', 'two words', `has "quote" and space`, 'plain']
    expect(parseArgs(argsToText(args))).toEqual(args)
    expect(argsToText([])).toBe('')
  })
})

describe('parseEnv', () => {
  it('reads NAME=value lines, keeping everything after the first =', () => {
    expect(parseEnv('A=1\n\n  B = x=y \nC=')).toEqual({ env: { A: '1', B: ' x=y', C: '' } })
  })
  it('names the first bad line', () => {
    expect(parseEnv('A=1\nnoequals').badLine).toBe(2)
    expect(parseEnv('1BAD=x').badLine).toBe(1)
    expect(parseEnv('=x').badLine).toBe(1)
    expect(parseEnv('has space=x').badLine).toBe(1)
  })
  it('round-trips through envToText', () => {
    expect(parseEnv(envToText({ A: '1', B: 'two' })).env).toEqual({ A: '1', B: 'two' })
    expect(envToText({})).toBe('')
    expect(envToText({ A: undefined })).toBe('A=')
  })
})

describe('toCustomAgent', () => {
  it('trims and splits what the form holds', () => {
    expect(toCustomAgent({ id: 'custom-x', name: ' X ', command: ' /bin/x ', args: '--acp', env: 'K=v' })).toEqual({
      agent: { id: 'custom-x', name: 'X', command: '/bin/x', args: ['--acp'], env: { K: 'v' } },
      badEnvLine: undefined,
    })
  })
  it('reports a bad environment line', () => {
    expect(toCustomAgent({ id: '', name: 'n', command: 'c', args: '', env: 'oops' }).badEnvLine).toBe(1)
  })
})

it('has a message for every way a check can fail', () => {
  expect(Object.keys(checkReasonKey).sort()).toEqual(['notacp', 'notexecutable', 'notfound', 'signin', 'timeout'])
})
