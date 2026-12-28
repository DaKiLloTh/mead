import { useTranslation } from 'react-i18next'
import { api, type Greedy } from './api'
import { useConfirm } from '../context/ConfirmContext'
import { askBeforeChange, findOpenApps, settleOpenApps, type RunningDeps } from './runningApps'
import type { ConfirmResult } from '../components/ConfirmBox'
import type { RunningApp } from './api'

/**
 * The checks for open apps before a cask is upgraded or removed, bound to the
 * app's confirm dialog and API. The logic itself is in runningApps.ts.
 */
export function useRunningApps() {
  const { t } = useTranslation()
  const confirm = useConfirm()
  const deps: RunningDeps = {
    confirm,
    quit: api.quitApps,
    stillOpen: (names) => ({
      title: t('runningApps.stillOpenTitle'),
      body: t('runningApps.stillOpenBody', { names: names.join(', ') }),
      confirmLabel: t('runningApps.continueAnyway'),
    }),
  }
  const note = t('runningApps.note')
  return {
    /** Before upgrading these casks. Resolves true to go ahead. */
    beforeUpgrade(casks: string[], name: string): Promise<boolean> {
      if (casks.length === 0) return Promise.resolve(true)
      return askBeforeChange(deps, () => api.runningApps(casks), {
        title: t('runningApps.upgradeTitle', { name }),
        body: note,
      })
    },
    /** Before Upgrade all, which asks the backend which casks it would upgrade. */
    beforeUpgradeAll(greedy: Greedy): Promise<boolean> {
      return askBeforeChange(deps, () => api.runningAppsForUpgradeAll(greedy), {
        title: t('runningApps.upgradeAllTitle'),
        body: note,
      })
    },
    /** Which of these casks have an app open. For a confirm that lists them itself. */
    open(casks: string[]): Promise<RunningApp[]> {
      if (casks.length === 0) return Promise.resolve([])
      return findOpenApps(() => api.runningApps(casks))
    },
    /** After a confirm that listed the open apps. Resolves true to go ahead. */
    settle(apps: RunningApp[], result: ConfirmResult): Promise<boolean> {
      return settleOpenApps(deps, apps, result)
    },
    /** The sentence that explains the list, to add to a confirm's own text. */
    note,
  }
}
