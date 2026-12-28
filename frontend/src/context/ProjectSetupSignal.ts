import { signal } from '@preact/signals'
import { Events } from '@wailsio/runtime'
import { api, type InstallPreview, type ProjectItem, type ProjectPlan } from '../lib/api'
import { openPanelForProject } from './AssistantChatSignal'
import { bump } from './RefreshSignal'

export type ProjectState = 'choose' | 'scanning' | 'ready' | 'error'

export interface ProjectSetup {
  state: ProjectState
  /** The folder being scanned or shown. Blank while choosing. */
  path: string
  plan: ProjectPlan | null
  error: string
  /** The tools ticked, by tool name. */
  selected: string[]
  /** Sizes and trust for what is ticked. Null while there is none or it is being worked out. */
  preview: InstallPreview | null
  previewLoading: boolean
  previewError: string
  writeBrewfile: boolean
  /** Running or finished install: the card says how it went. */
  install: 'idle' | 'running' | 'done' | 'failed'
}

const idle = (over: Partial<ProjectSetup> = {}): ProjectSetup => ({
  state: 'choose',
  path: '',
  plan: null,
  error: '',
  selected: [],
  preview: null,
  previewLoading: false,
  previewError: '',
  writeBrewfile: false,
  install: 'idle',
  ...over,
})

/** The project card in the Meadow panel, or null when there is none. */
export const projectSetupSignal = signal<ProjectSetup | null>(null)

// A newer scan or preview makes an older answer stale.
let scanSeq = 0
let previewSeq = 0

/** An item can be ticked when there is a formula to install. */
export function canTick(item: ProjectItem): boolean {
  return item.formula !== '' && (item.status === 'install' || item.status === 'mismatch' || item.status === 'managed')
}

/** The formulae that are ticked, in the plan's order. */
export function selectedFormulae(s: ProjectSetup): string[] {
  return (s.plan?.items ?? []).filter((i) => canTick(i) && s.selected.includes(i.tool)).map((i) => i.formula)
}

/** Opens the card where a folder is chosen. Meadow does not need to be on. */
export function startProjectSetup() {
  openPanelForProject()
  projectSetupSignal.value = idle()
}

/** Shows the folder chooser, then reads the folder. Cancelling leaves the card where it was. */
export async function chooseProjectFolder() {
  if (!projectSetupSignal.peek()) startProjectSetup()
  else openPanelForProject()
  try {
    const path = await api.pickProjectFolder()
    if (path) await scanProjectFolder(path)
  } catch (e) {
    const cur = projectSetupSignal.peek()
    if (cur && cur.state === 'choose') projectSetupSignal.value = { ...cur, error: String(e) }
  }
}

/** Reads a project folder and shows what it needs. */
export async function scanProjectFolder(path: string) {
  const trimmed = path.trim()
  if (!trimmed) return
  const seq = ++scanSeq
  openPanelForProject()
  projectSetupSignal.value = idle({ state: 'scanning', path: trimmed })
  try {
    const plan = await api.scanProject(trimmed)
    if (seq !== scanSeq) return
    projectSetupSignal.value = idle({
      state: 'ready',
      path: plan.path,
      plan,
      selected: plan.items.filter((i) => i.selected).map((i) => i.tool),
    })
    void refreshPreview()
  } catch (e) {
    if (seq !== scanSeq) return
    projectSetupSignal.value = idle({ state: 'error', path: trimmed, error: String(e) })
  }
}

/** Works out sizes and trust for what is ticked. */
export async function refreshPreview() {
  const cur = projectSetupSignal.peek()
  if (!cur || cur.state !== 'ready') return
  const names = selectedFormulae(cur)
  const seq = ++previewSeq
  if (names.length === 0) {
    void api.cancelInstallPreview()
    projectSetupSignal.value = { ...cur, preview: null, previewLoading: false, previewError: '' }
    return
  }
  projectSetupSignal.value = { ...cur, previewLoading: true, previewError: '' }
  try {
    const preview = await api.previewProject(names)
    if (seq !== previewSeq) return
    const now = projectSetupSignal.peek()
    if (now) projectSetupSignal.value = { ...now, preview, previewLoading: false }
  } catch (e) {
    if (seq !== previewSeq) return
    const now = projectSetupSignal.peek()
    if (now) projectSetupSignal.value = { ...now, preview: null, previewLoading: false, previewError: String(e) }
  }
}

/** Ticks or unticks a tool. */
export function toggleTool(tool: string) {
  const cur = projectSetupSignal.peek()
  if (!cur || cur.install === 'running') return
  const selected = cur.selected.includes(tool) ? cur.selected.filter((t) => t !== tool) : [...cur.selected, tool]
  projectSetupSignal.value = { ...cur, selected }
  void refreshPreview()
}

export function setWriteBrewfile(on: boolean) {
  const cur = projectSetupSignal.peek()
  if (cur) projectSetupSignal.value = { ...cur, writeBrewfile: on }
}

/**
 * Installs what is ticked in one job, which is the person's one approval. When it ends the folder is read
 * again, so the card shows what is installed now.
 */
export async function installProject(runAction: (action: () => Promise<string>) => Promise<{ status: string }>) {
  const cur = projectSetupSignal.peek()
  if (!cur || !cur.plan || cur.install === 'running') return
  const names = selectedFormulae(cur)
  if (names.length === 0) return
  projectSetupSignal.value = { ...cur, install: 'running' }
  const job = await runAction(() => api.installProject(cur.path, names, cur.writeBrewfile && !cur.plan!.hasBrewfile))
  bump()
  const failed = job.status !== 'success'
  await scanProjectFolder(cur.path)
  const after = projectSetupSignal.peek()
  if (after) projectSetupSignal.value = { ...after, install: failed ? 'failed' : 'done' }
}

/** Closes the card. */
export function closeProjectSetup() {
  scanSeq++
  previewSeq++
  void api.cancelInstallPreview()
  projectSetupSignal.value = null
}

let listening = false
/** Listens for a folder dropped on the panel, which Go reports as project:dropped. Starts once. */
export function startProjectEvents() {
  if (listening) return
  listening = true
  Events.On('project:dropped', (e: { data: string }) => void scanProjectFolder(String(e.data)))
}

export function resetProjectSetupForTests() {
  scanSeq++
  previewSeq++
  projectSetupSignal.value = null
}
