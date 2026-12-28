import { untracked, useSignal, useSignalEffect } from '@preact/signals'
import AskMeadowButton from '../components/AskMeadowButton'
import CodeBox from '../components/CodeBox'
import { useScreenReport } from '../context/ScreenContextSignal'
import { Trans, useTranslation } from 'react-i18next'
import { api, DuplicateApp, Vulnerability, VulnSeverity } from '../lib/api'
import { bySeverity, compareAffected, vulnUpgrade, type VulnUpgrade } from '../lib/vulnUpgrades'
import { useConfirm } from '../context/ConfirmContext'
import { useJobs } from '../context/JobsContext'
import { securityFocusSignal } from '../context/SecurityFocusSignal'
import { outdatedSignal } from '../context/OutdatedSignal'
import { snoozedUntil } from '../context/UserDataContext'
import { scanVulnerabilities, upgradeVulnerable, vulnScanSignal } from '../context/VulnScanSignal'
import {
  AlertIcon,
  ArrowUpCircleIcon,
  CopyIcon,
  ExternalLinkIcon,
  FingerprintIcon,
  ShieldIcon,
  TapIcon,
  WrenchIcon,
} from '../components/Icons'
import VerifyTab from '../components/VerifyTab'
import TrustTab from '../components/TrustTab'
import ErrorAlert from '../components/ErrorAlert'
import LoadingRow from '../components/LoadingRow'
import ExternalLink from '../components/ExternalLink'
import SeverityBadge from '../components/SeverityBadge'
import PatchedBadge from '../components/PatchedBadge'
import Tabs, { TabPanel } from '../components/Tabs'
import PageTitle from '../components/PageTitle'
import TableShell from '../components/TableShell'
import StatusBanner from '../components/StatusBanner'
import SummaryStat from '../components/SummaryStat'

type Tab = 'vulns' | 'verify' | 'duplicates' | 'missing' | 'trust'

const ADVISORIES_SHOWN = 3

function Advisories({ open }: { open: Vulnerability[] }) {
  const { t } = useTranslation()
  const showAll = useSignal(false)
  const sorted = bySeverity(open)
  const shown = showAll.value ? sorted : sorted.slice(0, ADVISORIES_SHOWN)
  return (
    <div className="flex flex-wrap gap-1">
      {shown.map((vuln) => (
        <ExternalLink
          key={vuln.id}
          className="badge badge-sm badge-outline gap-1"
          href={`https://osv.dev/vulnerability/${vuln.id}`}
          title={vuln.summary || vuln.id}
        >
          {vuln.id}
          <SeverityBadge severity={vuln.severity as VulnSeverity} size="xs" />
          <ExternalLinkIcon className="size-3" />
        </ExternalLink>
      ))}
      {shown.length < open.length && (
        <button type="button" className="btn btn-xs btn-ghost" onClick={() => (showAll.value = true)}>
          {t('security.moreAdvisories', { count: open.length - shown.length })}
        </button>
      )}
    </div>
  )
}

function UpgradeCell({
  upgrade,
  disabled,
  onUpgrade,
}: {
  upgrade: VulnUpgrade
  disabled: boolean
  onUpgrade: (name: string) => void
}) {
  const { t } = useTranslation()
  if (upgrade.state === 'unknown') return null
  if (upgrade.state === 'none') return <span className="text-xs text-base-content/60">{t('security.noUpdateYet')}</span>
  return (
    <div className="flex flex-col items-start gap-1">
      <span className="font-mono text-xs truncate max-w-full" title={upgrade.version}>
        {upgrade.version}
      </span>
      {upgrade.state === 'pinned' ? (
        <span className="badge badge-sm badge-outline">{t('common.badgePinned')}</span>
      ) : (
        <button
          data-guide="security-row-upgrade"
          type="button"
          className="btn btn-xs btn-primary"
          disabled={disabled}
          onClick={() => onUpgrade(upgrade.name)}
        >
          {t('common.upgrade')}
        </button>
      )}
      {upgrade.state === 'snoozed' && (
        <span className="badge badge-sm badge-outline">{t('security.badgeSnoozed')}</span>
      )}
    </div>
  )
}

export default function Security() {
  const { t } = useTranslation()
  const tab = useSignal<Tab>('vulns')
  useScreenReport('security', () => [`tab: ${tab.value}`])

  const { runAction } = useJobs()
  const confirm = useConfirm()
  const { results: vulns, busy, cleared, rescanError } = vulnScanSignal.value

  const dupes = useSignal<DuplicateApp[] | null>(null)
  const dupesLoading = useSignal(false)

  const missing = useSignal<string[] | null>(null)
  const missingLoading = useSignal(false)

  async function scanDupes() {
    dupesLoading.value = true
    try {
      const results = await api.findDuplicateApps()
      dupes.value = results
    } finally {
      dupesLoading.value = false
    }
  }

  async function scanMissing() {
    missingLoading.value = true
    try {
      const results = await api.missing()
      missing.value = results
    } finally {
      missingLoading.value = false
    }
  }

  // Looking at Security clears the menu bar's badge for new vulnerabilities.
  useSignalEffect(() => untracked(() => void api.clearVulnAlerts().catch(() => {})))
  // Arriving from a notification with nothing scanned yet: scan, so there's
  // something to show for the package. The scan only reads.
  useSignalEffect(() => {
    if (securityFocusSignal.value && !vulnScanSignal.peek().results && vulnScanSignal.peek().busy === null) {
      untracked(() => void scanVulnerabilities().catch(() => {}))
    }
  })
  const focus = securityFocusSignal.value

  const affected = (vulns ?? [])
    .filter((v) => v.open.length > 0)
    .map((v) => ({ ...v, upgrade: vulnUpgrade(v, outdatedSignal.value.items, (name) => !!snoozedUntil(name, false)) }))
    .sort(compareAffected)
  const shown = focus ? affected.filter((v) => v.name === focus) : affected
  const patchedOnly = (vulns ?? []).filter((v) => v.open.length === 0 && v.patched.length > 0)
  const errored = (vulns ?? []).filter((v) => v.error)
  // A failed `brew vulns` run reports the same error for every package.
  const scanErrors = [...new Set(errored.map((v) => v.error))]

  const upgradesIn = (state: 'available' | 'snoozed') =>
    affected.flatMap((v) => (v.upgrade.state === state ? [{ ...v.upgrade, from: v.version }] : []))

  async function upgradeAllVulnerable() {
    const available = upgradesIn('available')
    const snoozed = upgradesIn('snoozed')
    const list = available.map((u) => `${u.name} ${u.from} \u2192 ${u.version}`).join('\n')
    const { ok, checked } = await confirm({
      title: t('security.upgradeVulnerable'),
      body: [list, t('security.upgradeNote')].filter(Boolean).join('\n\n'),
      confirmLabel: t('common.upgrade'),
      checkboxes: snoozed.length
        ? [
            {
              label: t('security.includeSnoozed', { names: snoozed.map((u) => u.name).join(', ') }),
              defaultChecked: available.length === 0,
            },
          ]
        : undefined,
    })
    const names = [...available, ...(checked[0] ? snoozed : [])].map((u) => u.name)
    if (ok && names.length > 0) await upgradeVulnerable(names, runAction)
  }

  const description = (
    <Trans
      i18nKey="security.vulnsDescription"
      components={
        {
          a1: (
            <ExternalLink className="link" href="https://osv.dev">
              OSV.dev
            </ExternalLink>
          ),
        } as any
      }
    />
  )
  const summary = vulns ? (
    <>
      {t('security.scanSummary', { count: vulns.length, affectedCount: affected.length })}
      {patchedOnly.length > 0 && t('security.scanSummaryPatchedSuffix', { count: patchedOnly.length })}
      {errored.length > 0 && t('security.scanSummaryErroredSuffix', { count: errored.length })}.
    </>
  ) : null

  return (
    <div className="p-6">
      <PageTitle>{t('security.title')}</PageTitle>
      <p className="text-(--text-muted) text-sm mb-4">{t('security.subtitle')}</p>

      <Tabs
        idBase="security"
        guide="security-tabs"
        value={tab.value}
        onChange={(id) => (tab.value = id)}
        items={[
          {
            id: 'vulns',
            label: (
              <>
                <ShieldIcon className="size-3.5 mr-1" aria-hidden /> {t('security.tabVulnerabilities')}
              </>
            ),
          },
          {
            id: 'verify',
            label: (
              <>
                <FingerprintIcon className="size-3.5 mr-1" /> {t('security.tabVerify')}
              </>
            ),
          },
          {
            id: 'duplicates',
            label: (
              <>
                <CopyIcon className="size-3.5 mr-1" /> {t('security.tabDuplicates')}
              </>
            ),
          },
          {
            id: 'missing',
            label: (
              <>
                <WrenchIcon className="size-3.5 mr-1" /> {t('security.tabMissingDeps')}
              </>
            ),
          },
          {
            id: 'trust',
            label: (
              <>
                <TapIcon className="size-3.5 mr-1" aria-hidden /> {t('security.tabTrust')}
              </>
            ),
          },
        ]}
        className="tabs tabs-box tabs-sm w-fit mb-4"
      />

      <TabPanel idBase="security" value={tab.value}>
        {tab.value === 'vulns' && (
          <div className="space-y-4">
            <StatusBanner
              tone={!vulns ? 'idle' : affected.length > 0 ? 'bad' : errored.length > 0 ? 'warn' : 'ok'}
              pose="guard"
              title={
                !vulns
                  ? t('security.heroIdleTitle')
                  : affected.length > 0
                    ? t('security.heroOpenTitle')
                    : errored.length > 0
                      ? t('security.statUnchecked')
                      : t('security.heroClearTitle')
              }
              actions={
                <>
                  <button
                    data-guide="security-scan"
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={busy !== null}
                    onClick={scanVulnerabilities}
                  >
                    {busy === 'scan' ? (
                      <span className="loading loading-spinner loading-xs" />
                    ) : (
                      <ShieldIcon className="size-4" />
                    )}
                    {t('security.scanFormulae')}
                  </button>
                  {affected.some((v) => v.upgrade.state === 'available' || v.upgrade.state === 'snoozed') && (
                    <button
                      data-guide="security-upgrade-vulnerable"
                      type="button"
                      className="btn btn-sm"
                      disabled={busy !== null}
                      onClick={upgradeAllVulnerable}
                    >
                      <ArrowUpCircleIcon className="size-4" /> {t('security.upgradeVulnerable')}
                    </button>
                  )}
                </>
              }
            >
              {!vulns ? (
                description
              ) : (
                <>
                  {affected.length === 0 && patchedOnly.length === 0 && errored.length === 0 && (
                    <span role="status" className="block text-(--text-primary) font-medium">
                      {t('security.noVulnerabilities')}
                    </span>
                  )}
                  {summary}
                </>
              )}
            </StatusBanner>

            {focus && (
              <div className="flex flex-wrap items-center gap-3 text-sm" data-testid="security-focus">
                <span>{t('security.focusShowing', { name: focus })}</span>
                <button type="button" className="btn btn-xs" onClick={() => (securityFocusSignal.value = null)}>
                  {t('security.focusShowAll')}
                </button>
              </div>
            )}
            {focus && vulns && shown.length === 0 && (
              <div role="status" className="alert alert-success alert-soft text-sm">
                {t('security.focusNoneOpen', { name: focus })}
              </div>
            )}

            {busy === 'rescan' && <LoadingRow>{t('security.checkingAgain')}</LoadingRow>}
            {cleared.length > 0 && (
              <div role="status" className="alert alert-success alert-soft text-sm">
                {t('security.cleared', { names: cleared.join(', ') })}
              </div>
            )}
            {rescanError && (
              <ErrorAlert
                title={t('security.rescanErrorTitle')}
                message={rescanError}
                className="text-sm"
                bee={false}
              />
            )}

            {vulns && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <SummaryStat label={t('security.statChecked')} value={vulns.length} />
                  <SummaryStat
                    label={t('security.statAffected')}
                    value={affected.length}
                    tone={affected.length > 0 ? 'bad' : 'ok'}
                  />
                  <SummaryStat
                    label={t('security.statPatched')}
                    value={patchedOnly.length + affected.filter((v) => v.patched.length > 0).length}
                    tone="ok"
                  />
                  <SummaryStat
                    label={t('security.statUnchecked')}
                    value={errored.length}
                    tone={errored.length > 0 ? 'warn' : 'default'}
                  />
                </div>
                <p className="text-xs text-(--text-muted)">{description}</p>

                {scanErrors.length > 0 && (
                  <ErrorAlert
                    title={t('security.scanErrorTitle')}
                    message={scanErrors.join('\n')}
                    className="text-sm"
                    bee={false}
                  />
                )}

                {affected.length === 0 && patchedOnly.length === 0 ? null : (
                  <>
                    {shown.length > 0 && (
                      <TableShell
                        colgroup={[
                          <col />,
                          <col className="w-28" />,
                          <col className="hidden @4xl:table-column w-80" />,
                          <col className="w-32" />,
                        ]}
                      >
                        <thead>
                          <tr>
                            <th>{t('security.colPackage')}</th>
                            <th>{t('security.colVersion')}</th>
                            <th>{t('security.colUpdate')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {shown.map((v) => (
                            <tr key={v.name}>
                              <td className="font-medium">
                                <span className="flex items-center gap-1">
                                  <span className="wrap-anywhere min-w-0">{v.name}</span>
                                  <AskMeadowButton
                                    compact
                                    item={{
                                      label: t('assistant.attachVuln', { name: v.name }),
                                      detail: `vulnerable formula: ${v.name} ${v.version}. Advisories: ${v.open.map((a) => `${a.id} (${a.severity})${a.summary ? ': ' + a.summary : ''}`).join('; ')}`,
                                    }}
                                    question={t('assistant.askVuln', { name: v.name })}
                                  />
                                </span>
                                <div className="mt-1.5 font-normal">
                                  <Advisories open={v.open} />
                                  {v.patched.length > 0 && (
                                    <div className="mt-1 flex items-center gap-1 text-xs text-base-content/60">
                                      <PatchedBadge size="xs" />{' '}
                                      {t('security.patchedCount', { count: v.patched.length })}
                                    </div>
                                  )}
                                </div>
                              </td>
                              <td className="font-mono text-xs truncate" title={v.version}>
                                {v.version}
                              </td>

                              <td>
                                <UpgradeCell
                                  upgrade={v.upgrade}
                                  disabled={busy !== null}
                                  onUpgrade={(name) => upgradeVulnerable([name], runAction)}
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </TableShell>
                    )}

                    {!focus && patchedOnly.length > 0 && (
                      <div className="rounded-box border border-base-300 bg-base-200 shadow-card p-3 space-y-2">
                        <div className="text-xs text-base-content/60 flex items-center gap-1.5">
                          <PatchedBadge size="xs" />
                          {t('security.patchedOnlyHeading', { count: patchedOnly.length })}
                        </div>
                        <div className="space-y-1.5">
                          {patchedOnly.map((v) => (
                            <div key={v.name} className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-medium">{v.name}</span>
                              <span className="font-mono text-base-content/50" title={v.version}>
                                {v.version}
                              </span>
                              <div className="flex flex-wrap gap-1">
                                {v.patched.map((vuln) => (
                                  <ExternalLink
                                    key={vuln.id}
                                    className="badge badge-xs badge-outline gap-1"
                                    href={`https://osv.dev/vulnerability/${vuln.id}`}
                                    title={vuln.summary || vuln.id}
                                  >
                                    {vuln.id} <ExternalLinkIcon className="size-3" />
                                  </ExternalLink>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {tab.value === 'verify' && <VerifyTab />}
        {tab.value === 'trust' && <TrustTab />}

        {tab.value === 'duplicates' && (
          <div className="space-y-3">
            <p className="text-sm text-base-content/70">{t('security.duplicatesDescription')}</p>
            <button
              data-guide="security-scan-duplicates"
              type="button"
              className="btn btn-sm btn-primary"
              disabled={dupesLoading.value}
              onClick={scanDupes}
            >
              {dupesLoading.value ? (
                <span className="loading loading-spinner loading-xs" />
              ) : (
                <CopyIcon className="size-4" />
              )}
              {t('security.scanDuplicates')}
            </button>

            {dupes.value && (
              <div className="mt-2">
                {dupes.value.length === 0 ? (
                  <div role="status" className="alert alert-success alert-soft text-sm">
                    {t('security.noDuplicates')}
                  </div>
                ) : (
                  <TableShell
                    colgroup={[<col />, <col className="w-28 @2xl:w-36" />, <col className="w-28 @2xl:w-36" />]}
                  >
                    <thead>
                      <tr>
                        <th>{t('security.colName')}</th>
                        <th>{t('security.colFormulaVersion')}</th>
                        <th>{t('security.colCaskVersion')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dupes.value.map((d) => (
                        <tr key={d.name}>
                          <td className="font-medium flex items-center gap-1.5 min-w-0">
                            <AlertIcon className="size-4 text-warning shrink-0" />{' '}
                            <span className="wrap-anywhere min-w-0">{d.name}</span>
                          </td>
                          <td className="font-mono text-xs truncate" title={d.formulaVersion}>
                            {d.formulaVersion}
                          </td>
                          <td className="font-mono text-xs truncate" title={d.caskVersion}>
                            {d.caskVersion}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </TableShell>
                )}
              </div>
            )}
          </div>
        )}

        {tab.value === 'missing' && (
          <div className="space-y-3">
            <p className="text-sm text-base-content/70">{t('security.missingDescription')}</p>
            <button
              data-guide="security-scan-missing"
              type="button"
              className="btn btn-sm btn-primary"
              disabled={missingLoading.value}
              onClick={scanMissing}
            >
              {missingLoading.value ? (
                <span className="loading loading-spinner loading-xs" />
              ) : (
                <WrenchIcon className="size-4" />
              )}
              {t('security.checkMissing')}
            </button>

            {missing.value && (
              <div className="mt-2">
                {missing.value.length === 0 ? (
                  <div role="status" className="alert alert-success alert-soft text-sm">
                    {t('security.nothingMissing')}
                  </div>
                ) : (
                  <CodeBox label={t('codeBox.missing')} className="max-h-96">
                    {missing.value.join('\n')}
                  </CodeBox>
                )}
              </div>
            )}
          </div>
        )}
      </TabPanel>
    </div>
  )
}
