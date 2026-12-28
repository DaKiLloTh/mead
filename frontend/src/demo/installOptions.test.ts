import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { fakeInstallCommandLine, fakeInstallOptionChoices } from './installOptions'

// The Go list, read from its source, so the demo and the stories can't drift from it.
const goSource = readFileSync(path.resolve(__dirname, '../../../internal/brew/installoptions.go'), 'utf8')
const goIds = [...goSource.matchAll(/InstallOption\{ID: "([\w-]+)", Flag: "(--[\w-]+)"/g)].map((m) => ({
  id: m[1],
  flag: m[2],
}))

describe('the fake install options', () => {
  it('list every option Go has, with the same flag, once', () => {
    expect(goIds.length).toBeGreaterThan(8)
    const seen = new Map<string, string>()
    for (const command of ['install', 'reinstall'] as const)
      for (const cask of [false, true]) for (const o of fakeInstallOptionChoices(command, cask)) seen.set(o.id, o.flag)
    expect([...seen.entries()].sort()).toEqual(goIds.map((g) => [g.id, g.flag]).sort())
  })

  it('apply to the kinds Go says', () => {
    const ids = (command: string, cask: boolean) => fakeInstallOptionChoices(command, cask).map((o) => o.id)
    expect(ids('install', false)).toEqual([
      'build-from-source',
      'head',
      'force-bottle',
      'skip-link',
      'only-dependencies',
      'ignore-dependencies',
      'keep-tmp',
      'overwrite',
      'force',
      'verbose',
    ])
    expect(ids('install', true)).toEqual(['force', 'adopt', 'skip-cask-deps', 'verbose'])
    expect(ids('reinstall', false)).toEqual(['build-from-source', 'force-bottle', 'keep-tmp', 'force', 'verbose'])
    expect(ids('reinstall', true)).toEqual(['adopt', 'skip-cask-deps', 'verbose'])
    expect(ids('upgrade', false)).toEqual([])
  })

  it('only name conflicts that are offered with the option', () => {
    for (const cask of [false, true])
      for (const o of fakeInstallOptionChoices('install', cask)) {
        const offered = fakeInstallOptionChoices('install', cask).map((x) => x.id)
        for (const c of o.conflicts ?? []) expect(offered).toContain(c)
      }
  })
})

describe('fakeInstallCommandLine', () => {
  it('writes the flags in the list order, after --cask', () => {
    expect(fakeInstallCommandLine('install', 'wget', false, ['verbose', 'build-from-source'])).toBe(
      'brew install --build-from-source --verbose wget'
    )
    expect(fakeInstallCommandLine('reinstall', 'firefox', true, ['adopt'])).toBe(
      'brew reinstall --cask --adopt firefox'
    )
    expect(fakeInstallCommandLine('install', 'wget', false, [])).toBe('brew install wget')
  })
})
