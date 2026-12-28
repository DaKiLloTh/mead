// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/preact'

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
vi.mock('../lib/api', () => ({ api: { copyText: vi.fn() } }))

import { attachedSignal, chatDraftSignal, chatEnabledSignal, resetChatForTests } from '../context/AssistantChatSignal'
import SetupCheckCard, { PassedRow, StatusLabel } from './SetupCheckCard'
import { setupFine, setupNoBrew, setupTroubled } from '../test/setupFixtures'

afterEach(cleanup)
const card = (id: string, report = setupTroubled) => {
  const check = report.checks.find((c) => c.id === id)!
  render(
    <ul>
      <SetupCheckCard check={check} report={report} />
    </ul>
  )
}

it('says what the check is, its status in words, and the explanation for its reason', () => {
  card('admin')
  expect(screen.getByRole('heading', { name: 'setup.checks.admin.title' })).toBeTruthy()
  expect(screen.getByText('setup.status.warning')).toBeTruthy()
  expect(screen.getByText(/setup.checks.admin.noAppDir/)).toBeTruthy()
  expect(screen.getByText(/user=sam/)).toBeTruthy()
})

it('explains an Intel Homebrew next to an Apple Silicon one', () => {
  const report = {
    ...setupTroubled,
    checks: setupTroubled.checks.map((c) => (c.id === 'brews' ? { ...c, reason: 'intelAndArm' } : c)),
  }
  card('brews', report)
  expect(screen.getByText(/setup.checks.brews.intelAndArm/)).toBeTruthy()
})

it('uses the plain explanation when there is no reason', () => {
  card('prefix')
  expect(
    screen.getByText(/setup.checks.prefix.explain .*prefix=\/Users\/sam\/homebrew std=\/opt\/homebrew/)
  ).toBeTruthy()
})

it('lists the folders and the commands to copy, each with its label', () => {
  card('ownership')
  expect(screen.getByText('/Users/sam/homebrew/Cellar')).toBeTruthy()
  expect(screen.getByText('setup.runInTerminal')).toBeTruthy()
  expect(screen.getByText('setup.cmd.chown')).toBeTruthy()
  expect(screen.getByText('sudo chown -R sam /Users/sam/homebrew')).toBeTruthy()
})

it('shows both shell commands', () => {
  card('shell')
  expect(screen.getByText('setup.cmd.shellLine')).toBeTruthy()
  expect(screen.getByText('setup.cmd.shellAppend')).toBeTruthy()
})

it('shows what hides what, with the source, the programs and where they came from', () => {
  card('shadow')
  const pyenv = screen.getByText('/Users/sam/.pyenv/shims').closest('li')!
  expect(within(pyenv).getByText(/setup.source.pyenv/)).toBeTruthy()
  expect(within(pyenv).getByText('python3').getAttribute('title')).toBe('setup.fromFormula formula=python@3.13')
  expect(within(pyenv).getByText('setup.fromProfile')).toBeTruthy()
  const system = screen.getByText('/usr/bin').closest('li')!
  expect(within(system).queryByText('setup.fromProfile')).toBeNull()
  expect(within(system).getByText('setup.andMore count=28')).toBeTruthy()
  expect(within(pyenv).queryByText(/setup.andMore/)).toBeNull()
})

it('shows the casks', () => {
  card('casks')
  expect(screen.getByText('zoom')).toBeTruthy()
  expect(screen.getByText('brew upgrade --cask microsoft-teams zoom')).toBeTruthy()
})

it('shows the problem without a list when there is nothing to list', () => {
  card('brew', setupNoBrew)
  expect(screen.getByText('setup.status.problem')).toBeTruthy()
  expect(screen.getByText(/setup.checks.brew.noAdmin/)).toBeTruthy()
  expect(screen.getByText('setup.cmd.untar')).toBeTruthy()
})

it('a passed check is one line with a tick', () => {
  const check = setupFine.checks[0]
  render(
    <ul>
      <PassedRow check={check} report={setupFine} />
    </ul>
  )
  expect(screen.getByText('setup.checks.brew.title')).toBeTruthy()
  expect(screen.getByText(/setup.checks.brew.ok/)).toBeTruthy()
  expect(screen.getByText(/setup.status.ok/)).toBeTruthy()
})

it('a skipped check says why, with the reason when there is one', () => {
  const skipped = { ...setupNoBrew.checks[2] }
  const { unmount } = render(
    <ul>
      <PassedRow check={skipped} report={setupNoBrew} />
    </ul>
  )
  expect(screen.getByText(/setup.checks.ownership.skipped/)).toBeTruthy()
  unmount()
  render(
    <ul>
      <PassedRow check={{ ...skipped, id: 'shadow', reason: 'notOnPath' }} report={setupNoBrew} />
    </ul>
  )
  expect(screen.getByText(/setup.checks.shadow.notOnPath/)).toBeTruthy()
})

it('has a status label for each status', () => {
  render(<StatusLabel status="info" />)
  expect(screen.getByText('setup.status.info')).toBeTruthy()
})

it('offers Ask Meadow only while Meadow is on, with the finding and what it is about attached', () => {
  resetChatForTests()
  card('shadow')
  expect(screen.queryByRole('button', { name: /assistant.ask/ })).toBeNull()
  cleanup()
  chatEnabledSignal.value = true
  card('shadow')
  fireEvent.click(screen.getByRole('button', { name: /assistant.ask/ }))
  expect(chatDraftSignal.value).toBe('assistant.askSetup')
  const detail = attachedSignal.value?.detail ?? ''
  expect(detail).toContain('Setup check shadow (warning)')
  expect(detail).toContain('/Users/sam/.pyenv/shims (pyenv): pip, python3')
  cleanup()
  card('ownership')
  fireEvent.click(screen.getByRole('button', { name: /assistant.ask/ }))
  expect(attachedSignal.value?.detail).toContain('Setup check ownership (problem, noAdmin)')
  resetChatForTests()
})
