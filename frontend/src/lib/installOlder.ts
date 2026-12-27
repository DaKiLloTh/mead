import type { TFunction } from 'i18next'
import { api } from './api'

type Confirm = (o: {
  title: string
  body?: string
  confirmLabel?: string
  checkboxes?: { label: string }[]
}) => Promise<{ ok: boolean; checked?: boolean[] }>
type Job = { status: string }

export interface InstallOlderDeps {
  confirm: Confirm
  runAction: (action: () => Promise<string>) => Promise<Job>
  notify: (kind: 'success' | 'error', message: string) => void
  t: TFunction
}

/**
 * Installs an older version of a formula as name@version: confirm, fetch
 * Homebrew's history if it isn't here, install, then remove the history again
 * if mead fetched it. `previous` words the confirmation for the version before an upgrade and offers to pin the current one.
 * Returns whether it installed.
 */
export async function installOlderVersion(
  { confirm, runAction, notify, t }: InstallOlderDeps,
  name: string,
  version: string,
  previous = false
): Promise<boolean> {
  try {
    const tapped = await api.coreTapped()
    const body = previous ? t('history.previousConfirmBody', { name, version }) : t('packageDetail.olderConfirmBody')
    const { ok, checked } = await confirm({
      title: previous
        ? t('history.previousConfirmTitle', { name, version })
        : t('packageDetail.olderConfirmTitle', { name, version }),
      body: [body, !tapped && t('packageDetail.olderConfirmHistory')].filter(Boolean).join('\n\n'),
      confirmLabel: t('common.install'),
      checkboxes: previous ? [{ label: t('history.previousPin', { name }) }] : undefined,
    })
    if (!ok) return false
    if (!tapped && (await runAction(api.tapCore)).status !== 'success') return false
    try {
      const job = await runAction(() => api.installVersion(name, version))
      if (job.status !== 'success') return false
      notify('success', t('packageDetail.olderInstalled', { name: `${name}@${version}` }))
      if (previous && checked?.[0]) await runAction(() => api.pin(name))
      return true
    } finally {
      if (!tapped) await runAction(api.untapCore)
    }
  } catch (e) {
    notify('error', String(e))
    return false
  }
}
