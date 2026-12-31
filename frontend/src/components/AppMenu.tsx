import { untracked, useSignalEffect, type ReadonlySignal } from '@preact/signals'
import { Browser, Events, Window } from '@wailsio/runtime'
import { useTranslation } from 'react-i18next'
import { capabilitiesSignal } from '../context/CapabilitiesSignal'
import { bump } from '../context/RefreshSignal'
import { stepTextSize, textSizeSignal } from '../context/TextSizeSignal'
import { dialogOpenSignal } from '../context/ToolbarSignal'
import { languageSignal } from '../i18n'
import { api } from '../lib/api'
import { buildAppMenu, viewForCommand } from '../lib/appMenu'
import { parseLinkCommand, parseSecurityCommand, type LinkAction } from '../lib/deepLink'
import { securityFocusSignal } from '../context/SecurityFocusSignal'
import { SHOW_SETTING_COMMAND, showSetting } from '../context/SettingsSignal'
import { thisWindow } from '../lib/thisWindow'
import type { ViewKey } from './Sidebar'

interface Props {
  updating: ReadonlySignal<boolean>
  onUpdate: () => void
  onUpgradeAll: () => void
  onNavigate: (view: ViewKey) => void
  /** A mead:// link was opened. */
  onLink: (action: LinkAction) => void
}

/** Keeps the Mac menu bar current and runs its commands. Draws nothing. */
export default function AppMenu({ updating, onUpdate, onUpgradeAll, onNavigate, onLink }: Props) {
  const { t } = useTranslation()

  useSignalEffect(() => {
    void languageSignal.value
    const { caps } = capabilitiesSignal.value
    if (!caps?.hasNativeMenus) return
    const size = textSizeSignal.value
    const items = buildAppMenu(t, {
      capabilities: caps,
      dialogOpen: dialogOpenSignal.value,
      updating: updating.value,
      canEnlargeText: stepTextSize(size, 1) !== size,
      canShrinkText: stepTextSize(size, -1) !== size,
    })
    untracked(() => {
      api.setMenuBar(items).catch((e) => {
        console.error('Failed to update the menu bar:', e)
      })
    })
  })

  // The menu bar item shows when there's no page to translate for it.
  useSignalEffect(() => {
    void languageSignal.value
    if (!capabilitiesSignal.value.caps?.hasNativeMenus) return
    api
      .setMenuBarLabels({
        available: t('menu.updatesAvailable', { number: '{number}' }),
        upToDate: t('updates.subtitleUpToDate'),
        checking: t('updates.checking'),
        checkFailed: t('menu.checkFailed'),
        upgradeAll: t('common.upgradeAll'),
        open: t('menu.openMead'),
        quit: t('menu.quit'),
        vulnerabilities: t('menu.vulnerabilities', { number: '{number}' }),
        vulnTitle: t('menu.vulnTitle', { name: '{name}' }),
        vulnTitleMany: t('menu.vulnTitleMany', { number: '{number}' }),
        vulnBody: t('menu.vulnBody', { severity: '{severity}', ids: '{ids}' }),
        vulnSeverity: {
          critical: t('menu.vulnSeverityCritical'),
          high: t('menu.vulnSeverityHigh'),
          medium: t('menu.vulnSeverityMedium'),
          low: t('menu.vulnSeverityLow'),
          unknown: t('menu.vulnSeverityUnknown'),
        },
      })
      .catch((e) => {
        console.error('Failed to translate the menu bar item:', e)
      })
  })

  // The palette listens for 'find' itself.
  function run(id: string) {
    const link = parseLinkCommand(id)
    if (link) {
      void Window.Get('main').Focus()
      onLink(link)
      return
    }
    if (id.startsWith(SHOW_SETTING_COMMAND)) {
      showSetting(id.slice(SHOW_SETTING_COMMAND.length))
      return
    }
    const focus = parseSecurityCommand(id)
    if (focus) {
      void Window.Get('main').Focus()
      securityFocusSignal.value = focus
      onNavigate('security')
      return
    }
    const view = viewForCommand(id)
    // The menu bar also works from mead's other windows.
    if (id === 'find' || view) void Window.Get('main').Focus()
    if (view) onNavigate(view)
    else if (id === 'refresh') bump()
    else if (id === 'update') onUpdate()
    else if (id === 'upgradeAll') onUpgradeAll()
    else if (id === 'textDefault') textSizeSignal.value = 'md'
    else if (id === 'textBigger') textSizeSignal.value = stepTextSize(textSizeSignal.value, 1)
    else if (id === 'textSmaller') textSizeSignal.value = stepTextSize(textSizeSignal.value, -1)
    else if (id === 'website') void Browser.OpenURL('https://getmead.app')
    else if (id === 'report') void Browser.OpenURL('https://github.com/DaKiLloTh/mead/issues')
  }

  useSignalEffect(() => Events.On('menu:command', (event) => run(event.data)))

  // Where there is no menu bar to hold the shortcut (Linux, the browser build), Command or Control and comma
  // still opens Settings.
  useSignalEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== ',' || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return
      if (capabilitiesSignal.peek().caps?.hasNativeMenus) return
      e.preventDefault()
      onNavigate('settings')
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  // What the menu bar item opened this window for.
  useSignalEffect(() =>
    untracked(() => {
      if (thisWindow.kind === 'main' && thisWindow.run) run(thisWindow.run)
    })
  )

  return null
}
