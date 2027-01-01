import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, userEvent, waitFor } from 'storybook/test'
import ProjectSetupCard from './ProjectSetupCard'
import { projectSetupSignal, resetProjectSetupForTests, type ProjectSetup } from '../context/ProjectSetupSignal'
import { fakeProjectPlan, fakeProjectPreview, projectItem } from '../test/projectFixtures'
import { expectNoA11yViolations } from '../test/axe'

/** Puts the project card in the state a story shows. */
function card(over: Partial<ProjectSetup> = {}) {
  resetProjectSetupForTests()
  const plan = over.plan === undefined ? fakeProjectPlan() : over.plan
  projectSetupSignal.value = {
    state: 'ready',
    path: plan?.path ?? '/Users/sam/Code/web-app',
    plan,
    error: '',
    selected: plan?.items.filter((i) => i.selected).map((i) => i.tool) ?? [],
    preview: fakeProjectPreview(),
    previewLoading: false,
    previewError: '',
    vulns: {},
    writeBrewfile: false,
    install: 'idle',
    ...over,
  }
}

const meta: Meta<typeof ProjectSetupCard> = {
  title: 'Components/ProjectSetupCard',
  component: ProjectSetupCard,
  parameters: {
    backend: {
      'app.App.ScanProject': () => fakeProjectPlan(),
      'app.App.PickProjectFolder': () => '',
      'app.App.PreviewProject': () => fakeProjectPreview(),
      'app.App.InstallProject': () => 'job-project',
      'app.App.CancelInstallPreview': () => undefined,
      'app.App.PreviewInstallVulns': () => ({ pnpm: { state: 'checked', open: 2, patched: 0, highest: 'high' } }),
    },
  },
  decorators: [
    (Story) => (
      <div className="w-[24rem] bg-base-100 p-4">
        <Story />
      </div>
    ),
  ],
}
export default meta

type Story = StoryObj<typeof ProjectSetupCard>

/** Where it starts: a folder to choose, a path to type, a note about dropping. */
export const Choose: Story = {
  beforeEach: () => {
    resetProjectSetupForTests()
    projectSetupSignal.value = {
      state: 'choose',
      path: '',
      plan: null,
      error: '',
      selected: [],
      preview: null,
      previewLoading: false,
      previewError: '',
      vulns: {},
      writeBrewfile: false,
      install: 'idle',
    }
  },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole('heading', { name: 'Set up a project' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Choose a folder…' })).toBeVisible()
    await expect(canvas.getByText('You can also drop a folder on this panel.')).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

/** A typed path scans the folder. */
export const TypedPath: Story = {
  beforeEach: Choose.beforeEach,
  play: async ({ canvas }) => {
    const field = await canvas.findByLabelText("Or type the folder's path")
    const scan = canvas.getByRole('button', { name: 'Scan' })
    await expect(scan).toBeDisabled()
    await userEvent.type(field, '/Users/sam/Code/web-app')
    await expect(scan).toBeEnabled()
    await userEvent.click(scan)
    await expect(await canvas.findByRole('heading', { name: 'Set up web-app' })).toBeVisible()
  },
}

export const Scanning: Story = {
  beforeEach: () => card({ state: 'scanning', plan: null, preview: null, path: '/Users/sam/Code/web-app' }),
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole('status')).toHaveTextContent('Reading /Users/sam/Code/web-app')
    await expectNoA11yViolations(canvasElement)
  },
}

export const ErrorState: Story = {
  beforeEach: () =>
    card({
      state: 'error',
      plan: null,
      preview: null,
      error: "/Users/sam/Code/nope doesn't exist",
      path: '/Users/sam/Code/nope',
    }),
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByText("/Users/sam/Code/nope doesn't exist")).toBeVisible()
    await expect(canvas.getByRole('button', { name: /Try again|Retry/i })).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

/** The usual plan: two tools to install with sizes, one from asdf, one installed, one Homebrew lacks. */
export const Ready: Story = {
  beforeEach: () => card(),
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole('heading', { name: 'Set up web-app' })).toBeVisible()
    const tools = canvas.getAllByTestId('project-tool')
    await expect(tools).toHaveLength(5)
    await expect(canvas.getByRole('checkbox', { name: 'node' })).toBeChecked()
    await expect(canvas.getByRole('checkbox', { name: 'python' })).not.toBeChecked()
    await expect(canvas.getByText('asdf install')).toBeVisible()
    await expect(canvas.getByText('Not in Homebrew')).toBeVisible()
    await expect(canvas.getByTestId('project-totals')).toHaveTextContent('391.3 KB')
    await expect(canvas.getByRole('button', { name: 'Install selected (2)' })).toBeEnabled()
    await expectNoA11yViolations(canvasElement)
  },
}

/** Unticking changes the count and asks for sizes again. */
export const Untick: Story = {
  beforeEach: () => card(),
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole('checkbox', { name: 'pnpm' }))
    await expect(await canvas.findByRole('button', { name: 'Install selected (1)' })).toBeEnabled()
    await userEvent.click(canvas.getByRole('checkbox', { name: 'node' }))
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Install selected (0)' })).toBeDisabled())
  },
}

/** Vulnerabilities are still being checked when the sizes arrive, then the answer replaces the notice. */
export const VulnsArrive: Story = {
  beforeEach: () => {
    resetProjectSetupForTests()
    const preview = fakeProjectPreview()
    preview.items[1].vulns = { state: 'pending', open: 0, patched: 0 }
    card({ preview, vulns: { pnpm: { state: 'checked', open: 2, patched: 0, highest: 'high' } } })
  },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByText('Vulnerabilities: 2')).toBeVisible()
    await expect(canvas.queryByText('Checking vulnerabilities')).toBeNull()
    await expectNoA11yViolations(canvasElement)
  },
}

/** What was read, and what was left alone and why. */
export const FilesRead: Story = {
  beforeEach: () => card(),
  play: async ({ canvas, canvasElement }) => {
    const summary = await canvas.findByText('What was read: 3 files, 2 left alone')
    await userEvent.click(summary)
    await expect(canvas.getByText('.nvmrc')).toBeVisible()
    await expect(canvas.getByText(/looks like it holds secrets/)).toBeVisible()
    await expect(canvas.getByText(/mead never opens .env files/)).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

/** Mismatched versions, a conflict, an older tool, a README-only name and a command from elsewhere. */
export const Findings: Story = {
  beforeEach: () =>
    card({
      plan: fakeProjectPlan({
        items: [
          projectItem('node', {
            status: 'mismatch',
            formula: 'node@22',
            versioned: true,
            wanted: '22',
            installedFormula: 'node',
            installedVersion: '24.1.0',
            conflict: true,
          }),
          projectItem('go', {
            status: 'mismatch',
            formula: '',
            selected: false,
            installedFormula: 'go',
            installedVersion: '1.21.0',
            wanted: '>=1.22',
          }),
          projectItem('jq', {
            selected: false,
            fromReadme: true,
            sources: [{ file: 'README.md', detail: 'names it', version: '' }],
          }),
          projectItem('rust', {
            status: 'elsewhere',
            selected: false,
            path: '/Users/sam/.cargo/bin/rustc',
            formula: 'rust',
          }),
          projectItem('node-shim', {
            status: 'managed',
            shadowed: 'nvm',
            formula: 'node',
            selected: false,
            alternative: { manager: 'nvm', command: 'nvm install' },
          }),
        ],
        hasDocker: true,
        casks: ['iterm2'],
        foreign: ['acme/tools/thing'],
        managers: ['asdf', 'nvm'],
      }),
    }),
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByText('Files ask for different versions.')).toBeVisible()
    await expect(canvas.getByText(/go 1.21.0 is installed and older/i)).toBeVisible()
    await expect(canvas.getByText('Only the README asks for this, so it starts unticked.')).toBeVisible()
    await expect(canvas.getByText(/Found at \/Users\/sam\/.cargo\/bin\/rustc/)).toBeVisible()
    await expect(canvas.getByText(/comes from nvm, which is ahead of Homebrew/)).toBeVisible()
    await expect(canvas.getByText(/Docker itself isn't in this list/)).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

export const NothingFound: Story = {
  beforeEach: () => card({ plan: fakeProjectPlan({ items: [], files: [], skipped: [] }), preview: null }),
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByTestId('project-empty')).toBeVisible()
    await expect(canvas.queryByRole('button', { name: /Install selected/ })).toBeNull()
    await expectNoA11yViolations(canvasElement)
  },
}

/** Sizes still being worked out, then failing: installing is not held up. */
export const SizesPending: Story = {
  beforeEach: () => card({ preview: null, previewLoading: true }),
  play: async ({ canvas }) => {
    await expect((await canvas.findAllByText('Working out sizes…')).length).toBeGreaterThan(0)
    await expect(canvas.getByRole('button', { name: 'Install selected (2)' })).toBeEnabled()
  },
}

export const SizesFailed: Story = {
  beforeEach: () => card({ preview: null, previewError: 'offline' }),
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByText("Couldn't work out sizes: offline")).toBeVisible()
    await expectNoA11yViolations(canvasElement)
  },
}

export const Installing: Story = {
  beforeEach: () => card({ install: 'running' }),
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole('button', { name: /Installing/ })).toBeDisabled()
    await expect(canvas.getByRole('checkbox', { name: 'node' })).toBeDisabled()
    await expectNoA11yViolations(canvasElement)
  },
}

export const InstallDone: Story = {
  beforeEach: () => card({ install: 'done' }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('status')).toHaveTextContent('Done. The list is up to date.')
  },
}

export const InstallFailed: Story = {
  beforeEach: () => card({ install: 'failed' }),
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole('alert')).toHaveTextContent("The install didn't finish")
    await expectNoA11yViolations(canvasElement)
  },
}

/** The project has a Brewfile of its own, so mead offers none. */
export const ProjectHasBrewfile: Story = {
  beforeEach: () => card({ plan: fakeProjectPlan({ hasBrewfile: true }) }),
  play: async ({ canvas }) => {
    const box = await canvas.findByRole('checkbox', {
      name: "The project already has a Brewfile, so mead won't write one.",
    })
    await expect(box).toBeDisabled()
  },
}

/** A long folder path and long names wrap and don't push the card wider. */
export const LongNames: Story = {
  beforeEach: () => {
    const long =
      '/Users/samantha-longname/Code/clients/very-long-organisation-name/a-project-with-a-very-long-folder-name'
    card({
      path: long,
      plan: fakeProjectPlan({
        path: long,
        name: 'a-project-with-a-very-long-folder-name',
        items: [
          projectItem('golangci-lint-with-a-very-long-name', {
            wanted: '>=2.0.0-beta.1+build.12345',
            formula: 'golangci-lint-with-a-very-long-name',
          }),
        ],
      }),
      preview: null,
    })
  },
  play: async ({ canvas, canvasElement }) => {
    const section = await canvas.findByTestId('project-card')
    await expect(section.scrollWidth).toBeLessThanOrEqual(section.clientWidth + 1)
    await expectNoA11yViolations(canvasElement)
  },
}

/** Closing the card removes it. */
export const Close: Story = {
  beforeEach: () => card(),
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Close the project card' }))
    await waitFor(() => expect(projectSetupSignal.value).toBeNull())
    await expect(canvas.queryByTestId('project-card')).toBeNull()
  },
}
