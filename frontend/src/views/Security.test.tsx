// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${opts.count ?? opts.names}` : key),
  }),
  Trans: ({ i18nKey }: { i18nKey: string }) => <span>{i18nKey}</span>,
}))

const { scanVulnerabilities, rescanVulnerabilities, upgradeFormulae, confirm, bump, snoozed, clearVulnAlerts } =
  vi.hoisted(() => ({
    clearVulnAlerts: vi.fn(),
    scanVulnerabilities: vi.fn(),
    rescanVulnerabilities: vi.fn(),
    upgradeFormulae: vi.fn(),
    confirm: vi.fn(),
    bump: vi.fn(),
    snoozed: new Set<string>(),
  }))
vi.mock('../context/JobsContext', () => ({
  useJobs: () => ({ runAction: async (action: () => Promise<string>) => void (await action()) }),
}))
vi.mock('../context/ConfirmContext', () => ({ useConfirm: () => confirm }))
vi.mock('../context/RefreshSignal', () => ({ bump }))
vi.mock('../components/TrustTab', () => ({ default: () => <p>the trust tab</p> }))
vi.mock('../context/UserDataContext', () => ({
  snoozedUntil: (name: string) => (snoozed.has(name) ? new Date() : null),
}))
vi.mock('../context/OutdatedSignal', async () => {
  const { signal } = await import('@preact/signals')
  return { outdatedSignal: signal({ items: null, loading: true, error: null }) }
})
vi.mock('../lib/api', () => ({
  api: {
    scanVulnerabilities,
    rescanVulnerabilities,
    upgradeFormulae,
    clearVulnAlerts: () => clearVulnAlerts(),
    findDuplicateApps: async () => [{ name: 'foo', formulaVersion: '1', caskVersion: '2' }],
    missing: async () => ['libfoo'],
  },
}))

import { outdatedSignal } from '../context/OutdatedSignal'
import { securityFocusSignal } from '../context/SecurityFocusSignal'
import { initialVulnScanState, vulnScanSignal } from '../context/VulnScanSignal'
import type { OutdatedPackage } from '../lib/api'
import Security from './Security'
import { attachedSignal, chatDraftSignal, chatEnabledSignal, resetChatForTests } from '../context/AssistantChatSignal'

const vuln = (id: string, severity: string, summary = '') => ({
  id,
  severity,
  summary,
  aliases: [],
  fixedVersions: [],
})

function result(over: Record<string, unknown>) {
  return { name: 'pkg', isCask: false, version: '1.0', open: [], patched: [], skipped: false, ...over }
}

beforeEach(() => {
  vi.resetAllMocks()
  snoozed.clear()
  vulnScanSignal.value = initialVulnScanState
  outdatedSignal.value = { items: null, loading: true, error: null }
  upgradeFormulae.mockResolvedValue('job')
  clearVulnAlerts.mockResolvedValue(undefined)
  securityFocusSignal.value = null
})
afterEach(cleanup)

async function scan(results: unknown[]) {
  scanVulnerabilities.mockResolvedValue(results)
  const view = render(<Security />)
  fireEvent.click(view.getByText('security.scanFormulae'))
  await waitFor(() => expect(view.container.textContent).toContain('security.scanSummary'))
  return view
}

describe('Security vulnerabilities tab', () => {
  it('starts with the guard bee banner and a scan button', () => {
    const view = render(<Security />)
    expect(view.getByRole('heading', { name: 'security.heroIdleTitle' })).toBeTruthy()
    expect(view.getByTestId('honeycomb')).toBeTruthy()
    expect(view.queryByText('security.statAffected')).toBeNull()
  })

  it('says vulnerabilities were found and counts them in the stat tiles', async () => {
    const view = await scan([result({ name: 'openssl@3', open: [vuln('CVE-1', 'high')] }), result({ name: 'jq' })])
    expect(view.getByRole('heading', { name: 'security.heroOpenTitle' })).toBeTruthy()
    expect(view.getByText('security.statAffected').nextElementSibling?.textContent).toBe('1')
    expect(view.getByText('security.statChecked').nextElementSibling?.textContent).toBe('2')
  })

  it('says it is all clear in the banner', async () => {
    const view = await scan([result({ name: 'jq' })])
    expect(view.getByRole('heading', { name: 'security.heroClearTitle' })).toBeTruthy()
  })

  it('shows the all-clear when nothing is open or patched', async () => {
    const view = await scan([result({ name: 'jq' })])
    expect(view.getByText('security.noVulnerabilities')).toBeTruthy()
  })

  it('renders an open advisory with its severity badge and osv.dev link', async () => {
    const view = await scan([result({ name: 'libheif', open: [vuln('OSV-2020-2308', 'medium', 'Heap overflow')] })])
    expect(view.getByText('security.severityMedium')).toBeTruthy()
    const link = view.container.querySelector('a[href="https://osv.dev/vulnerability/OSV-2020-2308"]')
    expect(link).not.toBeNull()
    expect(link?.getAttribute('title')).toBe('Heap overflow')
    expect(view.container.textContent).not.toContain('security.patchedOnlyHeading')
  })

  it('shows a patched count next to a package that has both open and patched advisories', async () => {
    const view = await scan([
      result({ name: 'augeas', open: [vuln('OSV-2020-1540', 'high')], patched: [vuln('CVE-2025-2588', 'unknown')] }),
    ])
    expect(view.getByText('security.patchedCount:1')).toBeTruthy()
    expect(view.getByText('security.severityHigh')).toBeTruthy()
  })

  it('lists patched-only packages separately and does not count them as affected', async () => {
    const view = await scan([result({ name: 'augeas', patched: [vuln('CVE-2025-2588', 'unknown', '')] })])
    expect(view.getByText('security.patchedOnlyHeading:1')).toBeTruthy()
    expect(view.container.textContent).toContain('CVE-2025-2588')
    expect(view.container.textContent).toContain('security.scanSummaryPatchedSuffix:1')
    expect(view.container.textContent).not.toContain('security.noVulnerabilities')
    const link = view.container.querySelector('a[href="https://osv.dev/vulnerability/CVE-2025-2588"]')
    expect(link?.getAttribute('title')).toBe('CVE-2025-2588')
  })

  it('mentions packages that could not be checked in the summary', async () => {
    const view = await scan([result({ name: 'x', error: 'boom' })])
    expect(view.container.textContent).toContain('security.scanSummaryErroredSuffix:1')
  })

  it('shows why a scan failed, once, instead of the all-clear', async () => {
    const view = await scan([
      result({ name: 'x', error: 'curl is too old' }),
      result({ name: 'y', error: 'curl is too old' }),
    ])
    expect(view.getByText('security.scanErrorTitle')).toBeTruthy()
    expect(view.getByText('curl is too old')).toBeTruthy()
    expect(view.queryByText('security.noVulnerabilities')).toBeNull()
  })
})

it('shows three advisories, worst first, until asked for more', async () => {
  const ids = ['CVE-1', 'CVE-2', 'CVE-3', 'CVE-4']
  const view = await scan([
    result({ name: 'ffmpeg', open: [...ids.map((id) => vuln(id, 'unknown')), vuln('CVE-9', 'critical')] }),
  ])
  const links = () => [...view.container.querySelectorAll('td a')].map((a) => a.getAttribute('title'))
  expect(links()).toEqual(['CVE-9', 'CVE-1', 'CVE-2'])
  fireEvent.click(view.getByText('security.moreAdvisories:2'))
  expect(links()).toEqual(['CVE-9', ...ids])
})

describe('upgrading vulnerable packages', () => {
  const bad = (name: string) => result({ name, open: [vuln('CVE-1', 'high')] })
  const setOutdated = (...names: string[]) => {
    outdatedSignal.value = {
      items: names.map(
        (name) =>
          ({
            name: name.replace('!', ''),
            isCask: false,
            installedVersions: ['1.0'],
            currentVersion: '1.1',
            pinned: name.endsWith('!'),
          }) as OutdatedPackage
      ),
      loading: false,
      error: null,
    }
  }
  const row = (view: ReturnType<typeof render>, name: string) => view.getByText(name).closest('tr')!

  it('upgrades one package, checks every affected one again, and says what is clear', async () => {
    setOutdated('curl', 'git')
    rescanVulnerabilities.mockResolvedValue([result({ name: 'curl', version: '1.1' }), bad('git')])
    const view = await scan([bad('curl'), bad('git'), result({ name: 'jq' })])

    fireEvent.click(row(view, 'curl').querySelector('button')!)
    await waitFor(() => view.getByText('security.cleared:curl'))

    expect(upgradeFormulae).toHaveBeenCalledWith(['curl'])
    expect(rescanVulnerabilities).toHaveBeenCalledWith(['curl', 'git'])
    expect(bump).toHaveBeenCalled()
    expect(view.queryByText('curl')).toBeNull()
    expect(view.getByText('git')).toBeTruthy()
  })

  it("doesn't claim a fix when the vulnerability is still there", async () => {
    setOutdated('curl')
    rescanVulnerabilities.mockResolvedValue([bad('curl')])
    const view = await scan([bad('curl')])
    fireEvent.click(row(view, 'curl').querySelector('button')!)
    await waitFor(() => expect(vulnScanSignal.value.busy).toBeNull())
    expect(view.getByText('curl')).toBeTruthy()
    expect(view.container.textContent).not.toContain('security.cleared')
  })

  it.each([
    ['reports an error per package', () => Promise.resolve([result({ name: 'curl', error: 'offline' })])],
    ['fails outright', () => Promise.reject(new Error('offline'))],
  ])('keeps the package listed when the second scan %s', async (_, again) => {
    setOutdated('curl')
    rescanVulnerabilities.mockImplementation(again)
    const view = await scan([bad('curl')])
    fireEvent.click(row(view, 'curl').querySelector('button')!)
    await waitFor(() => view.getByText('security.rescanErrorTitle'))
    expect(view.container.textContent).toContain('offline')
    expect(view.getByText('curl')).toBeTruthy()
    expect(view.container.textContent).not.toContain('security.cleared')
  })

  it('says when there is no update, and offers nothing for a pinned package', async () => {
    setOutdated('held!')
    const view = await scan([bad('curl'), bad('held')])
    expect(row(view, 'curl').textContent).toContain('security.noUpdateYet')
    expect(row(view, 'held').textContent).toContain('common.badgePinned')
    expect(view.container.querySelector('td button')).toBeNull()
    expect(view.queryByText('security.upgradeVulnerable')).toBeNull()
  })

  it('says nothing about updates before they have loaded', async () => {
    const view = await scan([bad('curl')])
    expect(view.container.textContent).not.toContain('security.noUpdateYet')
  })

  it.each([
    [{ ok: true, checked: [false] }, ['curl']],
    [{ ok: true, checked: [true] }, ['curl', 'git']],
    [{ ok: false, checked: [true] }, null],
  ])('asks before upgrading them all: %j', async (answer, names) => {
    setOutdated('curl', 'git')
    snoozed.add('git')
    confirm.mockResolvedValue(answer)
    rescanVulnerabilities.mockResolvedValue([])
    const view = await scan([bad('curl'), bad('git'), bad('zsh')])
    fireEvent.click(view.getByText('security.upgradeVulnerable'))
    await waitFor(() => expect(confirm).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r))

    const asked = confirm.mock.calls[0][0]
    expect(asked.body).toContain('curl 1.0 \u2192 1.1')
    expect(asked.body).not.toContain('git')
    expect(asked.checkboxes).toEqual([{ label: 'security.includeSnoozed:git', defaultChecked: false }])
    if (names) expect(upgradeFormulae).toHaveBeenCalledWith(names)
    else expect(upgradeFormulae).not.toHaveBeenCalled()
  })

  it('keeps the results after leaving the page', async () => {
    const view = await scan([bad('curl')])
    view.unmount()
    expect(render(<Security />).getByText('curl')).toBeTruthy()
  })
})

describe('Security other tabs', () => {
  it('lists duplicate installs', async () => {
    const view = render(<Security />)
    fireEvent.click(view.getByText('security.tabDuplicates'))
    fireEvent.click(view.getByText('security.scanDuplicates'))
    await waitFor(() => view.getByText('foo'))
  })

  it('lists missing dependencies', async () => {
    const view = render(<Security />)
    fireEvent.click(view.getByText('security.tabMissingDeps'))
    fireEvent.click(view.getByText('security.checkMissing'))
    await waitFor(() => expect(view.container.textContent).toContain('libfoo'))
  })
})

describe('Security opened from a vulnerability notification', () => {
  it('clears the menu bar badge when looked at', () => {
    render(<Security />)
    expect(clearVulnAlerts).toHaveBeenCalledOnce()
  })

  it('scans by itself and shows only that package, with a way back to all', async () => {
    securityFocusSignal.value = 'wget'
    scanVulnerabilities.mockResolvedValue([
      result({ name: 'wget', open: [vuln('CVE-1', 'high')] }),
      result({ name: 'curl', open: [vuln('CVE-2', 'low')] }),
    ])
    const view = render(<Security />)
    await waitFor(() => expect(view.container.textContent).toContain('security.scanSummary'))
    expect(scanVulnerabilities).toHaveBeenCalledOnce()
    expect(view.getByTestId('security-focus').textContent).toContain('security.focusShowing')
    expect(view.getByText('CVE-1', { exact: false })).toBeTruthy()
    expect(view.queryByText('CVE-2', { exact: false })).toBeNull()
    // The banner and tiles still count everything.
    expect(view.getByText('security.statAffected').nextElementSibling?.textContent).toBe('2')

    fireEvent.click(view.getByText('security.focusShowAll'))
    await waitFor(() => expect(view.getByText('CVE-2', { exact: false })).toBeTruthy())
    expect(securityFocusSignal.value).toBeNull()
  })

  it('does not scan again when there are results already', async () => {
    securityFocusSignal.value = 'wget'
    vulnScanSignal.value = {
      ...initialVulnScanState,
      results: [result({ name: 'wget', open: [vuln('CVE-1', 'high')] })],
    }
    render(<Security />)
    expect(scanVulnerabilities).not.toHaveBeenCalled()
  })

  it('says so when the package has nothing open any more', async () => {
    securityFocusSignal.value = 'wget'
    vulnScanSignal.value = { ...initialVulnScanState, results: [result({ name: 'wget' })] }
    const view = render(<Security />)
    expect(view.getByText('security.focusNoneOpen:undefined')).toBeTruthy()
  })
})

describe('Ask Meadow', () => {
  it('is on each vulnerable row with its advisories, only while Meadow is on', async () => {
    resetChatForTests()
    const off = await scan([result({ name: 'libheif', open: [vuln('OSV-1', 'high', 'Heap overflow')] })])
    expect(off.queryByRole('button', { name: /assistant.askAbout/ })).toBeNull()
    cleanup()
    chatEnabledSignal.value = true
    const view = await scan([result({ name: 'libheif', open: [vuln('OSV-1', 'high', 'Heap overflow')] })])
    fireEvent.click(view.getByRole('button', { name: /assistant.askAbout/ }))
    expect(attachedSignal.value?.detail).toBe(
      'vulnerable formula: libheif 1.0. Advisories: OSV-1 (high): Heap overflow'
    )
    expect(chatDraftSignal.value).toContain('assistant.askVuln')
    resetChatForTests()
  })
})

describe('Security tabs', () => {
  it('opens Trust last, and moves to it with the End key', () => {
    const view = render(<Security />)
    const tabs = view.getAllByRole('tab')
    expect(tabs.map((t) => t.textContent?.trim())).toEqual([
      'security.tabVulnerabilities',
      'security.tabVerify',
      'security.tabDuplicates',
      'security.tabMissingDeps',
      'security.tabTrust',
    ])
    expect(view.queryByText('the trust tab')).toBeNull()
    fireEvent.keyDown(tabs[0], { key: 'End' })
    expect(view.getByText('the trust tab')).toBeTruthy()
    expect(view.getByRole('tab', { name: /security.tabTrust/ }).getAttribute('aria-selected')).toBe('true')
  })
})
