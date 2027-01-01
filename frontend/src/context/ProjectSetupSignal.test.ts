// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  pickProjectFolder: vi.fn(),
  scanProject: vi.fn(),
  previewProject: vi.fn(),
  installProject: vi.fn(),
  cancelInstallPreview: vi.fn(),
  previewInstallVulns: vi.fn(),
}))
vi.mock('../lib/api', () => ({ api }))
const on = vi.hoisted(() => vi.fn())
vi.mock('@wailsio/runtime', () => ({ Events: { On: on } }))
const bump = vi.hoisted(() => vi.fn())
vi.mock('./RefreshSignal', () => ({ bump }))

import {
  canTick,
  chooseProjectFolder,
  closeProjectSetup,
  installProject,
  projectSetupSignal,
  refreshPreview,
  resetProjectSetupForTests,
  scanProjectFolder,
  selectedFormulae,
  setWriteBrewfile,
  startProjectEvents,
  startProjectSetup,
  toggleTool,
} from './ProjectSetupSignal'
import { chatEnabledSignal, panelOpenSignal } from './AssistantChatSignal'
import { fakeProjectPlan, fakeProjectPreview, projectItem } from '../test/projectFixtures'

beforeEach(() => {
  vi.resetAllMocks()
  resetProjectSetupForTests()
  panelOpenSignal.value = false
  chatEnabledSignal.value = false
  api.scanProject.mockResolvedValue(fakeProjectPlan())
  api.previewProject.mockResolvedValue(fakeProjectPreview())
  api.cancelInstallPreview.mockResolvedValue(undefined)
})

describe('opening the card', () => {
  it('opens the panel for it even when Meadow is off', () => {
    startProjectSetup()
    expect(panelOpenSignal.value).toBe(true)
    expect(projectSetupSignal.value?.state).toBe('choose')
  })

  it('reads the folder that was chosen', async () => {
    api.pickProjectFolder.mockResolvedValue('/Users/sam/Code/web-app')
    await chooseProjectFolder()
    expect(api.scanProject).toHaveBeenCalledWith('/Users/sam/Code/web-app')
    expect(projectSetupSignal.value?.state).toBe('ready')
  })

  it('stays where it was when the chooser is cancelled', async () => {
    api.pickProjectFolder.mockResolvedValue('')
    await chooseProjectFolder()
    expect(api.scanProject).not.toHaveBeenCalled()
    expect(projectSetupSignal.value?.state).toBe('choose')
  })

  it('shows why the chooser failed', async () => {
    api.pickProjectFolder.mockRejectedValue('no dialog here')
    await chooseProjectFolder()
    expect(projectSetupSignal.value).toMatchObject({ state: 'choose', error: 'no dialog here' })
  })

  it('choosing again from a card that is showing a plan keeps the panel open', async () => {
    await scanProjectFolder('/x')
    panelOpenSignal.value = false
    api.pickProjectFolder.mockResolvedValue('')
    await chooseProjectFolder()
    expect(panelOpenSignal.value).toBe(true)
    expect(projectSetupSignal.value?.state).toBe('ready')
  })
})

describe('scanning', () => {
  it('ticks what the plan ticks and asks for sizes', async () => {
    await scanProjectFolder(' /Users/sam/Code/web-app ')
    const s = projectSetupSignal.value!
    expect(api.scanProject).toHaveBeenCalledWith('/Users/sam/Code/web-app')
    expect(s.selected).toEqual(['node', 'pnpm'])
    expect(selectedFormulae(s)).toEqual(['node@22', 'pnpm'])
    await vi.waitFor(() => expect(projectSetupSignal.value?.preview).not.toBeNull())
    expect(api.previewProject).toHaveBeenCalledWith(['node@22', 'pnpm'])
  })

  it('fills in the vulnerabilities that the preview left pending', async () => {
    const preview = fakeProjectPreview()
    preview.items[1].vulns = { state: 'pending', open: 0, patched: 0 }
    api.previewProject.mockResolvedValue(preview)
    const found = { pnpm: { state: 'checked', open: 0, patched: 0 } }
    api.previewInstallVulns.mockResolvedValue(found)
    await scanProjectFolder('/x')
    await vi.waitFor(() => expect(projectSetupSignal.value?.vulns).toEqual(found))
    expect(api.previewInstallVulns).toHaveBeenCalledWith(['pnpm'])
  })

  it('says unknown when the vulnerability check fails', async () => {
    const preview = fakeProjectPreview()
    preview.items[1].vulns = { state: 'pending', open: 0, patched: 0 }
    api.previewProject.mockResolvedValue(preview)
    api.previewInstallVulns.mockRejectedValue('offline')
    await scanProjectFolder('/x')
    await vi.waitFor(() =>
      expect(projectSetupSignal.value?.vulns.pnpm).toMatchObject({ state: 'unknown', reason: 'offline' })
    )
  })

  it('shows an error and keeps the path to try again', async () => {
    api.scanProject.mockRejectedValue("/x doesn't exist")
    await scanProjectFolder('/x')
    expect(projectSetupSignal.value).toMatchObject({ state: 'error', path: '/x', error: "/x doesn't exist" })
  })

  it('ignores a blank path', async () => {
    await scanProjectFolder('   ')
    expect(api.scanProject).not.toHaveBeenCalled()
  })

  it('drops an answer that a newer scan made stale', async () => {
    let finish: (p: unknown) => void = () => {}
    api.scanProject.mockReturnValueOnce(new Promise((r) => (finish = r)))
    const first = scanProjectFolder('/old')
    api.scanProject.mockResolvedValueOnce(fakeProjectPlan({ name: 'new' }))
    await scanProjectFolder('/new')
    finish(fakeProjectPlan({ name: 'old' }))
    await first
    expect(projectSetupSignal.value?.plan?.name).toBe('new')
  })

  it('goes to the folder dropped on the panel', async () => {
    startProjectEvents()
    startProjectEvents()
    expect(on).toHaveBeenCalledTimes(1)
    expect(on.mock.calls[0][0]).toBe('project:dropped')
    on.mock.calls[0][1]({ data: '/Users/sam/Code/dropped' })
    await vi.waitFor(() => expect(api.scanProject).toHaveBeenCalledWith('/Users/sam/Code/dropped'))
  })
})

describe('choosing what to install', () => {
  it('only offers what has a formula and something to do', () => {
    expect(canTick(projectItem('a'))).toBe(true)
    expect(canTick(projectItem('a', { status: 'mismatch' }))).toBe(true)
    expect(canTick(projectItem('a', { status: 'managed' }))).toBe(true)
    expect(canTick(projectItem('a', { status: 'installed' }))).toBe(false)
    expect(canTick(projectItem('a', { status: 'unavailable', formula: '' }))).toBe(false)
    expect(canTick(projectItem('a', { status: 'mismatch', formula: '' }))).toBe(false)
  })

  it('ticking and unticking changes the sizes asked for', async () => {
    await scanProjectFolder('/x')
    await vi.waitFor(() => expect(projectSetupSignal.value?.preview).not.toBeNull())
    toggleTool('pnpm')
    await vi.waitFor(() => expect(api.previewProject).toHaveBeenLastCalledWith(['node@22']))
    toggleTool('python')
    expect(selectedFormulae(projectSetupSignal.value!)).toEqual(['node@22', 'python@3.12'])
    toggleTool('python')
    toggleTool('node')
    await vi.waitFor(() => expect(projectSetupSignal.value?.preview).toBeNull())
    expect(api.cancelInstallPreview).toHaveBeenCalled()
  })

  it('keeps the old sizes out of view when working them out fails', async () => {
    await scanProjectFolder('/x')
    api.previewProject.mockRejectedValue('offline')
    toggleTool('pnpm')
    await vi.waitFor(() => expect(projectSetupSignal.value?.previewError).toBe('offline'))
    expect(projectSetupSignal.value?.preview).toBeNull()
  })

  it('ignores a ticked tool when nothing is open or while installing', async () => {
    toggleTool('node')
    expect(projectSetupSignal.value).toBeNull()
    await scanProjectFolder('/x')
    projectSetupSignal.value = { ...projectSetupSignal.value!, install: 'running' }
    toggleTool('node')
    expect(projectSetupSignal.value.selected).toContain('node')
  })

  it('refreshPreview does nothing without a plan', async () => {
    await refreshPreview()
    expect(api.previewProject).not.toHaveBeenCalled()
  })

  it('remembers the Brewfile choice', async () => {
    setWriteBrewfile(true)
    expect(projectSetupSignal.value).toBeNull()
    await scanProjectFolder('/x')
    setWriteBrewfile(true)
    expect(projectSetupSignal.value?.writeBrewfile).toBe(true)
  })
})

describe('installing', () => {
  it('runs one job for the ticked tools and reads the folder again', async () => {
    await scanProjectFolder('/x')
    setWriteBrewfile(true)
    api.installProject.mockResolvedValue('job-1')
    const runAction = vi.fn(async (action: () => Promise<string>) => {
      await action()
      return { status: 'success' }
    })
    api.scanProject.mockResolvedValue(
      fakeProjectPlan({ items: fakeProjectPlan().items.map((i) => (i.selected ? { ...i, status: 'installed' } : i)) })
    )
    await installProject(runAction)
    expect(api.installProject).toHaveBeenCalledWith('/Users/sam/Code/web-app', ['node@22', 'pnpm'], true)
    expect(api.scanProject).toHaveBeenCalledTimes(2)
    expect(bump).toHaveBeenCalled()
    expect(projectSetupSignal.value?.install).toBe('done')
  })

  it('does not write a Brewfile into a project that has one', async () => {
    api.scanProject.mockResolvedValue(fakeProjectPlan({ hasBrewfile: true }))
    await scanProjectFolder('/x')
    setWriteBrewfile(true)
    api.installProject.mockResolvedValue('job-1')
    await installProject(async (action) => {
      await action()
      return { status: 'success' }
    })
    expect(api.installProject.mock.calls[0][2]).toBe(false)
  })

  it('says when it failed', async () => {
    await scanProjectFolder('/x')
    await installProject(async () => ({ status: 'error' }))
    expect(projectSetupSignal.value?.install).toBe('failed')
  })

  it('does nothing with nothing ticked, no plan, or an install already running', async () => {
    const runAction = vi.fn()
    await installProject(runAction)
    await scanProjectFolder('/x')
    for (const t of ['node', 'pnpm']) toggleTool(t)
    await installProject(runAction)
    expect(runAction).not.toHaveBeenCalled()
    toggleTool('node')
    projectSetupSignal.value = { ...projectSetupSignal.value!, install: 'running' }
    await installProject(runAction)
    expect(runAction).not.toHaveBeenCalled()
  })
})

it('closes the card and stops a preview', async () => {
  await scanProjectFolder('/x')
  closeProjectSetup()
  expect(projectSetupSignal.value).toBeNull()
  expect(api.cancelInstallPreview).toHaveBeenCalled()
})
