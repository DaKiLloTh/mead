// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: Record<string, unknown>) => {
      const rest = o
        ? Object.entries(o)
            .filter(([k]) => k !== 'defaultValue')
            .map(([k, v]) => `${k}=${v}`)
        : []
      return rest.length ? `${key} ${rest.join(' ')}` : key
    },
  }),
}))
const m = vi.hoisted(() => ({
  api: {
    pickProjectFolder: vi.fn(),
    scanProject: vi.fn(),
    previewProject: vi.fn(),
    installProject: vi.fn(),
    cancelInstallPreview: vi.fn(),
    previewInstallVulns: vi.fn(),
    copyText: vi.fn(),
  },
  runAction: vi.fn(),
}))
vi.mock('../lib/api', () => ({ api: m.api }))
vi.mock('../context/JobsContext', () => ({ useJobs: () => ({ runAction: m.runAction }) }))
vi.mock('@wailsio/runtime', () => ({ Events: { On: vi.fn() } }))
vi.mock('../context/RefreshSignal', () => ({ bump: vi.fn() }))

import ProjectSetupCard from './ProjectSetupCard'
import {
  projectSetupSignal,
  resetProjectSetupForTests,
  scanProjectFolder,
  startProjectSetup,
} from '../context/ProjectSetupSignal'
import { fakeProjectPlan, fakeProjectPreview, projectItem } from '../test/projectFixtures'

beforeEach(() => {
  vi.resetAllMocks()
  resetProjectSetupForTests()
  m.api.scanProject.mockResolvedValue(fakeProjectPlan())
  m.api.previewProject.mockResolvedValue(fakeProjectPreview())
  m.api.cancelInstallPreview.mockResolvedValue(undefined)
  m.runAction.mockImplementation(async (action: () => Promise<string>) => {
    await action()
    return { status: 'success' }
  })
})
afterEach(() => act(() => cleanup()))

async function ready(plan = fakeProjectPlan()) {
  m.api.scanProject.mockResolvedValue(plan)
  const v = render(<ProjectSetupCard />)
  await act(() => scanProjectFolder(plan.path))
  await screen.findByText(/projectSetup.title/)
  return v
}

it('draws nothing when there is no project', () => {
  const v = render(<ProjectSetupCard />)
  expect(v.container.firstChild).toBeNull()
})

it('starts with a folder to choose, a path to type and a hint about dropping', async () => {
  startProjectSetup()
  m.api.pickProjectFolder.mockResolvedValue('')
  const v = render(<ProjectSetupCard />)
  expect(v.getByText('projectSetup.chooseTitle')).toBeTruthy()
  expect(v.getByText('projectSetup.dropHint')).toBeTruthy()
  const scan = v.getByRole('button', { name: 'projectSetup.scan' }) as HTMLButtonElement
  expect(scan.disabled).toBe(true)
  fireEvent.input(v.getByLabelText('projectSetup.pathLabel'), { target: { value: '~/Code/app' } })
  expect(scan.disabled).toBe(false)
  await act(async () => {
    fireEvent.submit(scan.closest('form')!)
  })
  expect(m.api.scanProject).toHaveBeenCalledWith('~/Code/app')
})

it('shows the chooser for a button press', async () => {
  startProjectSetup()
  m.api.pickProjectFolder.mockResolvedValue('/Users/sam/Code/web-app')
  const v = render(<ProjectSetupCard />)
  await act(async () => {
    fireEvent.click(v.getByRole('button', { name: /projectSetup.choose$/ }))
  })
  await screen.findByText(/projectSetup.title/)
  expect(m.api.scanProject).toHaveBeenCalledWith('/Users/sam/Code/web-app')
})

it('says it is reading while it waits', async () => {
  let finish: (p: unknown) => void = () => {}
  m.api.scanProject.mockReturnValue(new Promise((r) => (finish = r)))
  const v = render(<ProjectSetupCard />)
  act(() => void scanProjectFolder('/Users/sam/Code/web-app'))
  expect(v.getByRole('status').textContent).toContain('projectSetup.scanning')
  await act(async () => finish(fakeProjectPlan()))
})

it('shows an error with a way to try again', async () => {
  m.api.scanProject.mockRejectedValueOnce("/x doesn't exist")
  const v = render(<ProjectSetupCard />)
  await act(() => scanProjectFolder('/x'))
  expect(v.getByText("/x doesn't exist")).toBeTruthy()
  await act(async () => {
    fireEvent.click(v.getByRole('button', { name: /retry|common/i }))
  })
  expect(m.api.scanProject).toHaveBeenCalledTimes(2)
})

it('lists each tool with its status in words, what it wants and where from', async () => {
  const v = await ready()
  const rows = v.getAllByTestId('project-tool')
  expect(rows).toHaveLength(5)
  const node = rows[0]
  expect(within(node).getByText('node')).toBeTruthy()
  expect(within(node).getByText('projectSetup.wants version=22.11.0')).toBeTruthy()
  expect(within(node).getByText('projectSetup.status.install')).toBeTruthy()
  expect(within(node).getByText('projectSetup.from files=.nvmrc, package.json')).toBeTruthy()
  expect(within(rows[3]).getByText('projectSetup.status.installed')).toBeTruthy()
  expect(within(rows[4]).getByText('projectSetup.noteUnavailable')).toBeTruthy()
})

it('ticks what the plan ticks, and only the tools that can be installed have a box', async () => {
  const v = await ready()
  const boxes = v.getAllByRole('checkbox', { name: /node|pnpm|python/ })
  expect(boxes.map((b) => (b as HTMLInputElement).checked)).toEqual([true, true, false])
  expect(v.queryByRole('checkbox', { name: 'go' })).toBeNull()
  expect(v.queryByRole('checkbox', { name: 'rust' })).toBeNull()
})

it('shows sizes, trust badges and totals for what is ticked', async () => {
  const v = await ready()
  await screen.findByTestId('project-totals')
  expect(within(v.getByTestId('project-totals')).getByText('391.3 KB')).toBeTruthy()
  expect(v.getAllByText('324.7 KB').length).toBeGreaterThan(0)
  // The dependency that comes along is counted.
  expect(v.getByText('installPreview.dependencies count=1')).toBeTruthy()
  expect(v.getAllByText('installPreview.badgeAttested').length).toBeGreaterThan(0)
})

it('stops saying it is checking vulnerabilities once the answer is in', async () => {
  const preview = fakeProjectPreview()
  preview.items[1].vulns = { state: 'pending', open: 0, patched: 0 }
  m.api.previewProject.mockResolvedValue(preview)
  let answer: (v: unknown) => void = () => {}
  m.api.previewInstallVulns.mockReturnValue(new Promise((r) => (answer = r)))
  const v = await ready()
  expect(await v.findByText('installPreview.badgeVulnsChecking')).toBeTruthy()
  await act(async () => answer({ pnpm: { state: 'checked', open: 0, patched: 0 } }))
  expect(v.queryByText('installPreview.badgeVulnsChecking')).toBeNull()
})

it('asks for new sizes when a box is ticked or unticked, and the button counts what is ticked', async () => {
  const v = await ready()
  const install = v.getByRole('button', { name: 'projectSetup.install count=2' })
  await act(async () => {
    fireEvent.click(v.getByRole('checkbox', { name: 'pnpm' }))
  })
  expect(v.getByRole('button', { name: 'projectSetup.install count=1' })).toBeTruthy()
  expect(m.api.previewProject).toHaveBeenLastCalledWith(['node@22'])
  expect(install.isConnected).toBe(true)
})

it('says what a version manager does and gives its command to copy', async () => {
  const v = await ready()
  const python = v.getAllByTestId('project-tool')[2]
  expect(within(python).getByText('projectSetup.status.managed')).toBeTruthy()
  expect(within(python).getByText('projectSetup.noteManaged manager=asdf')).toBeTruthy()
  expect(within(python).getByText('asdf install')).toBeTruthy()
})

it('says which tool hides Homebrew on the PATH', async () => {
  const plan = fakeProjectPlan({
    items: [
      projectItem('node', {
        status: 'managed',
        shadowed: 'nvm',
        formula: 'node@22',
        selected: false,
        alternative: { manager: 'nvm', command: 'nvm install' },
      }),
    ],
  })
  const v = await ready(plan)
  expect(v.getByText('projectSetup.noteShadowed tool=node source=nvm')).toBeTruthy()
})

it('explains a mismatch, an older version, a conflict and a README-only name', async () => {
  const plan = fakeProjectPlan({
    items: [
      projectItem('node', {
        status: 'mismatch',
        formula: 'node@22',
        installedFormula: 'node',
        installedVersion: '24.1.0',
        conflict: true,
        versioned: true,
      }),
      projectItem('go', {
        status: 'mismatch',
        formula: '',
        selected: false,
        installedFormula: 'go',
        installedVersion: '1.21.0',
      }),
      projectItem('jq', {
        selected: false,
        fromReadme: true,
        sources: [{ file: 'README.md', detail: 'names it', version: '' }],
      }),
      projectItem('rustc', {
        status: 'elsewhere',
        formula: 'rust',
        selected: false,
        path: '/Users/sam/.cargo/bin/rustc',
      }),
    ],
  })
  const v = await ready(plan)
  expect(v.getByText(/projectSetup.noteMismatch formula=node version=24.1.0 target=node@22/)).toBeTruthy()
  expect(v.getByText('projectSetup.noteConflict')).toBeTruthy()
  expect(v.getByText('projectSetup.noteVersioned')).toBeTruthy()
  expect(v.getByText('projectSetup.noteOlder formula=go version=1.21.0')).toBeTruthy()
  expect(v.getByText('projectSetup.noteReadme')).toBeTruthy()
  expect(v.getByText('projectSetup.noteElsewhere path=/Users/sam/.cargo/bin/rustc')).toBeTruthy()
})

it('lists the files read and the ones left alone, with the reason', async () => {
  const v = await ready()
  const details = v.getByTestId('project-read')
  expect(within(details).getByText('projectSetup.readSummary count=3 left=2')).toBeTruthy()
  expect(within(details).getByText('.nvmrc')).toBeTruthy()
  expect(within(details).getByText('.env')).toBeTruthy()
  expect(details.textContent).toContain('projectSetup.skip.secret')
  expect(details.textContent).toContain('projectSetup.skip.tooLarge')
  expect(details.textContent).toContain('projectSetup.neverReads')
})

it('says so when the folder names no tool', async () => {
  const v = await ready(fakeProjectPlan({ items: [], files: [], skipped: [] }))
  expect(v.getByTestId('project-empty')).toBeTruthy()
  expect(v.queryByRole('button', { name: /projectSetup.install/ })).toBeNull()
})

it('notes Docker, apps, other taps, a big folder and the version managers here', async () => {
  const v = await ready(
    fakeProjectPlan({
      hasDocker: true,
      casks: ['iterm2'],
      foreign: ['acme/x/y'],
      truncated: true,
      managers: ['asdf', 'nvm'],
    })
  )
  for (const text of ['projectSetup.noteDocker', 'projectSetup.noteTruncated']) expect(v.getByText(text)).toBeTruthy()
  expect(v.getByText('projectSetup.noteCasks names=iterm2')).toBeTruthy()
  expect(v.getByText('projectSetup.noteForeign names=acme/x/y')).toBeTruthy()
  expect(v.getByText('projectSetup.noteManagers names=asdf, nvm')).toBeTruthy()
})

it('says when sizes could not be worked out, and installing is still possible', async () => {
  m.api.previewProject.mockRejectedValue('offline')
  const v = await ready()
  await screen.findByText('projectSetup.sizesError error=offline')
  expect((v.getByRole('button', { name: 'projectSetup.install count=2' }) as HTMLButtonElement).disabled).toBe(false)
})

it('installs what is ticked with one press, and writes a Brewfile only when asked', async () => {
  m.api.installProject.mockResolvedValue('job-1')
  const v = await ready()
  const brewfile = v.getByRole('checkbox', { name: 'projectSetup.brewfile' }) as HTMLInputElement
  expect(brewfile.checked).toBe(false)
  fireEvent.click(brewfile)
  await act(async () => {
    fireEvent.click(v.getByRole('button', { name: 'projectSetup.install count=2' }))
  })
  expect(m.api.installProject).toHaveBeenCalledTimes(1)
  expect(m.api.installProject).toHaveBeenCalledWith('/Users/sam/Code/web-app', ['node@22', 'pnpm'], true)
  await screen.findByText('projectSetup.installDone')
})

it('does not offer to write a Brewfile where there is one', async () => {
  const v = await ready(fakeProjectPlan({ hasBrewfile: true }))
  const box = v.getByRole('checkbox', { name: 'projectSetup.brewfileExists' }) as HTMLInputElement
  expect(box.disabled).toBe(true)
})

it('says the install failed', async () => {
  m.runAction.mockResolvedValue({ status: 'error' })
  const v = await ready()
  await act(async () => {
    fireEvent.click(v.getByRole('button', { name: 'projectSetup.install count=2' }))
  })
  expect((await screen.findByRole('alert')).textContent).toBe('projectSetup.installFailed')
})

it('holds the button while installing', async () => {
  let finish: (r: { status: string }) => void = () => {}
  m.runAction.mockReturnValue(new Promise((r) => (finish = r)))
  const v = await ready()
  await act(async () => {
    fireEvent.click(v.getByRole('button', { name: 'projectSetup.install count=2' }))
  })
  const busy = v.getByRole('button', { name: /projectSetup.installing/ }) as HTMLButtonElement
  expect(busy.disabled).toBe(true)
  expect((v.getByRole('checkbox', { name: 'node' }) as HTMLInputElement).disabled).toBe(true)
  await act(async () => finish({ status: 'success' }))
})

it('closes, and offers another folder', async () => {
  const v = await ready()
  m.api.pickProjectFolder.mockResolvedValue('')
  await act(async () => {
    fireEvent.click(v.getByRole('button', { name: 'projectSetup.another' }))
  })
  expect(m.api.pickProjectFolder).toHaveBeenCalled()
  fireEvent.click(v.getByRole('button', { name: 'projectSetup.close' }))
  expect(projectSetupSignal.value).toBeNull()
})
