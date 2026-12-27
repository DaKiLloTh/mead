import type { TFunction } from 'i18next'
import { navItems, type ViewKey } from '../components/Sidebar'
import type { Capabilities, MenuItem } from './api'
import { visibleNavItems } from './navCapabilities'

export interface AppMenuState {
  capabilities: Capabilities
  /** A dialog is open, so nothing behind it can be used. */
  dialogOpen: boolean
  updating: boolean
  canEnlargeText: boolean
  canShrinkText: boolean
}

const separator: MenuItem = { separator: true }

/** The command ID for going to a page. */
export const goCommand = (view: ViewKey) => `go:${view}`

/** The page a command goes to, or null if it's another kind of command. */
export function viewForCommand(id: string): ViewKey | null {
  return navItems.find((item) => goCommand(item.key) === id)?.key ?? null
}

/** Everything in mead's Mac menu bar. The commands are handled in AppMenu.tsx. */
export function buildAppMenu(t: TFunction, state: AppMenuState): MenuItem[] {
  const { dialogOpen } = state
  const command = (id: string, label: string, shortcut?: string, disabled = false): MenuItem => ({
    id,
    label,
    shortcut,
    disabled: dialogOpen || disabled,
  })
  const role = (name: string): MenuItem => ({ role: name, label: t(`menu.${name}`) })

  const pages = visibleNavItems(navItems, state.capabilities).filter((item) => item.key !== 'settings')
  const numbered = pages.filter((item) => item.key !== 'discover')
  return [
    {
      label: 'mead',
      items: [
        role('about'),
        separator,
        command(goCommand('settings'), t('menu.settings'), 'CmdOrCtrl+,'),
        separator,
        role('services'),
        separator,
        role('hide'),
        role('hideOthers'),
        role('showAll'),
        separator,
        // Run by SetMenuBar in Go, so it works whatever the page is doing.
        { id: 'quit', label: t('menu.quit'), shortcut: 'CmdOrCtrl+Q' },
      ],
    },
    { label: t('menu.file'), items: [role('closeWindow')] },
    {
      label: t('menu.edit'),
      items: [
        role('undo'),
        role('redo'),
        separator,
        role('cut'),
        role('copy'),
        role('paste'),
        role('delete'),
        role('selectAll'),
      ],
    },
    {
      label: t('menu.view'),
      items: [
        command('refresh', t('common.refresh'), 'CmdOrCtrl+R'),
        separator,
        command('textDefault', t('menu.textDefault'), 'CmdOrCtrl+0'),
        command('textBigger', t('menu.textBigger'), 'CmdOrCtrl+plus', !state.canEnlargeText),
        command('textSmaller', t('menu.textSmaller'), 'CmdOrCtrl+-', !state.canShrinkText),
        separator,
        role('fullScreen'),
      ],
    },
    {
      label: t('menu.go'),
      items: [
        command('find', t('menu.find'), 'CmdOrCtrl+K'),
        separator,
        // The first nine pages get Cmd+1 to Cmd+9. Discover has none, so it
        // doesn't move the shortcuts that were there before it.
        ...pages.map((item) => {
          const n = item.key === 'discover' ? -1 : numbered.indexOf(item)
          return command(goCommand(item.key), t(item.labelKey), n >= 0 && n < 9 ? `CmdOrCtrl+${n + 1}` : undefined)
        }),
      ],
    },
    {
      label: 'Homebrew',
      items: [command('update', t('common.updateHomebrew'), 'CmdOrCtrl+U', state.updating)],
    },
    { label: t('menu.window'), role: 'window', items: [role('minimize'), role('zoom'), separator, role('front')] },
    {
      label: t('menu.help'),
      items: [
        { id: 'website', label: t('menu.website') },
        { id: 'report', label: t('menu.report') },
      ],
    },
  ]
}
