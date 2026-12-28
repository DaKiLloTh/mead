import type { ProjectItem, ProjectPlan } from '../lib/api'
import { fakeInstallPreview, previewItem } from './installPreviewFixtures'

export function projectItem(tool: string, overrides: Partial<ProjectItem> = {}): ProjectItem {
  return {
    tool,
    formula: tool,
    versioned: false,
    wanted: '',
    sources: [{ file: 'package.json', detail: '', version: '' }],
    conflict: false,
    status: 'install',
    selected: true,
    explain: '',
    ...overrides,
  }
}

/** A web app: node and pnpm to install, Python from asdf, Go already here, a Rust that isn't in Homebrew. */
export function fakeProjectPlan(overrides: Partial<ProjectPlan> = {}): ProjectPlan {
  return {
    name: 'web-app',
    path: '/Users/sam/Code/web-app',
    files: [
      { path: '.nvmrc', bytes: 7 },
      { path: 'package.json', bytes: 412 },
      { path: 'api/go.mod', bytes: 60 },
    ],
    skipped: [
      { path: '.env', reason: 'secret' },
      { path: 'web/package.json', reason: 'tooLarge' },
    ],
    items: [
      projectItem('node', {
        formula: 'node@22',
        versioned: true,
        wanted: '22.11.0',
        sources: [
          { file: '.nvmrc', detail: '', version: '22.11.0' },
          { file: 'package.json', detail: 'engines.node', version: '>=20' },
        ],
      }),
      projectItem('pnpm', {
        wanted: '9.12.0',
        sources: [{ file: 'package.json', detail: 'packageManager', version: '9.12.0' }],
      }),
      projectItem('python', {
        formula: 'python@3.12',
        versioned: true,
        wanted: '3.12.1',
        status: 'managed',
        selected: false,
        alternative: { manager: 'asdf', command: 'asdf install' },
        sources: [{ file: '.tool-versions', detail: 'python', version: '3.12.1' }],
      }),
      projectItem('go', {
        wanted: '>=1.22',
        status: 'installed',
        selected: false,
        installedFormula: 'go',
        installedVersion: '1.23.4',
        sources: [{ file: 'api/go.mod', detail: 'go', version: '>=1.22' }],
      }),
      projectItem('rust', {
        formula: '',
        status: 'unavailable',
        selected: false,
        sources: [{ file: 'Cargo.toml', detail: '', version: '' }],
      }),
    ],
    casks: [],
    foreign: [],
    hasBrewfile: false,
    hasDocker: false,
    truncated: false,
    managers: ['asdf'],
    brewfile: '# Tools for web-app, from its own files, written by mead.\nbrew "node@22"\nbrew "pnpm"\n',
    ...overrides,
  }
}

/** Sizes for node@22 and pnpm, with one dependency that comes along. */
export function fakeProjectPreview() {
  return fakeInstallPreview({
    items: [
      previewItem('node@22', { version: '22.11.0' }),
      previewItem('pnpm', { version: '9.12.0' }),
      previewItem('icu4c@77', { requested: false }),
    ],
  })
}
