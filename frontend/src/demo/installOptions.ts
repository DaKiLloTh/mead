import type { InstallCommand, InstallOption } from '../lib/api'

/**
 * The install options, the way Go's brew.OptionsFor lists them, for the demo
 * and for tests. installOptions.test.ts checks this matches the Go list.
 */
const all: (InstallOption & { formula: [boolean, boolean]; cask: [boolean, boolean] })[] = [
  // formula: [install, reinstall]
  {
    id: 'build-from-source',
    flag: '--build-from-source',
    risk: 'build',
    formula: [true, true],
    cask: [false, false],
    conflicts: ['force-bottle'],
  },
  {
    id: 'head',
    flag: '--HEAD',
    risk: 'build',
    needsHead: true,
    formula: [true, false],
    cask: [false, false],
    conflicts: ['force-bottle'],
  },
  {
    id: 'force-bottle',
    flag: '--force-bottle',
    formula: [true, true],
    cask: [false, false],
    conflicts: ['build-from-source', 'head'],
  },
  {
    id: 'skip-link',
    flag: '--skip-link',
    formula: [true, false],
    cask: [false, false],
    conflicts: ['only-dependencies'],
  },
  {
    id: 'only-dependencies',
    flag: '--only-dependencies',
    formula: [true, false],
    cask: [false, false],
    conflicts: ['ignore-dependencies', 'skip-link'],
  },
  {
    id: 'ignore-dependencies',
    flag: '--ignore-dependencies',
    risk: 'unsupported',
    formula: [true, false],
    cask: [false, false],
    conflicts: ['only-dependencies'],
  },
  { id: 'keep-tmp', flag: '--keep-tmp', formula: [true, true], cask: [false, false] },
  { id: 'overwrite', flag: '--overwrite', formula: [true, false], cask: [false, false] },
  { id: 'force', flag: '--force', formula: [true, true], cask: [true, false], conflicts: ['adopt'] },
  { id: 'adopt', flag: '--adopt', formula: [false, false], cask: [true, true], conflicts: ['force'] },
  { id: 'skip-cask-deps', flag: '--skip-cask-deps', formula: [false, false], cask: [true, true] },
  { id: 'verbose', flag: '--verbose', formula: [true, true], cask: [true, true] },
]

/** The options for a command on a formula or a cask. */
export function fakeInstallOptionChoices(command: string, isCask: boolean): InstallOption[] {
  if (command !== 'install' && command !== 'reinstall') return []
  const at = command === 'install' ? 0 : 1
  const applies = (o: (typeof all)[number]) => (isCask ? o.cask[at] : o.formula[at])
  const offered = new Set(all.filter(applies).map((o) => o.id))
  return all.filter(applies).map(({ formula: _f, cask: _c, conflicts, ...o }) => {
    const here = (conflicts ?? []).filter((c) => offered.has(c))
    return here.length ? { ...o, conflicts: here } : o
  })
}

/** The command an install or reinstall runs, written as brew would be typed. */
export function fakeInstallCommandLine(
  command: InstallCommand,
  name: string,
  isCask: boolean,
  options: string[]
): string {
  const flags = fakeInstallOptionChoices(command, isCask)
    .filter((o) => options.includes(o.id))
    .map((o) => o.flag)
  return ['brew', command, ...(isCask ? ['--cask'] : []), ...flags, name].join(' ')
}
