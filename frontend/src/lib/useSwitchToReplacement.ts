import { useTranslation } from 'react-i18next'
import { api, type Deprecation } from './api'
import { useJobs } from '../context/JobsContext'
import { useConfirm } from '../context/ConfirmContext'
import { useUninstall } from './useUninstall'

/**
 * Switching from a deprecated package to its replacement. Asks first, installs
 * the replacement like any other install, then offers to uninstall the old one.
 * Resolves to true when the replacement was installed.
 */
export function useSwitchToReplacement() {
  const { t } = useTranslation()
  const { runAction } = useJobs()
  const confirm = useConfirm()
  const uninstallWithElevation = useUninstall()

  return async function switchTo(old: { name: string; isCask: boolean; installed: boolean }, d: Deprecation) {
    const replacement = d.replacement
    if (!replacement) return false
    const { ok } = await confirm({
      title: t('deprecation.switchConfirmTitle', { name: replacement }),
      body: t(old.installed ? 'deprecation.switchConfirmBodyInstalled' : 'deprecation.switchConfirmBody', {
        name: replacement,
        old: old.name,
      }),
      confirmLabel: t('deprecation.switchConfirmLabel', { name: replacement }),
    })
    if (!ok) return false
    const job = await runAction(() => api.install(replacement, d.replacementIsCask))
    if (job.status !== 'success') return false
    if (old.installed) {
      const { ok: remove } = await confirm({
        title: t('deprecation.removeOldTitle', { name: old.name }),
        body: t('deprecation.removeOldBody', { name: old.name, replacement }),
        confirmLabel: t('common.uninstall'),
        cancelLabel: t('deprecation.keepOld'),
        danger: true,
      })
      if (remove) {
        await uninstallWithElevation(
          { name: old.name, isCask: old.isCask, zap: false },
          {
            title: t('packageDetail.elevateUninstallTitle'),
            body: t('packageDetail.elevateUninstallBody'),
            confirmLabel: t('packageDetail.elevateUninstallConfirmLabel'),
          }
        )
      }
    }
    return true
  }
}
