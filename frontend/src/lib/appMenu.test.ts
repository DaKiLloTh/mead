import type { TFunction } from 'i18next'
import { describe, expect, it } from 'vitest'
import { defaultCapabilities } from '../context/capabilitiesCache'
import type { MenuItem } from './api'
import { buildAppMenu, viewForCommand, type AppMenuState } from './appMenu'

const t = ((key: string) => key) as TFunction
const state: AppMenuState = {
  capabilities: defaultCapabilities,
  dialogOpen: false,
  updating: false,
  canEnlargeText: true,
  canShrinkText: true,
}
const flat = (items: MenuItem[]): MenuItem[] => items.flatMap((i) => [i, ...flat(i.items ?? [])])
const build = (change: Partial<AppMenuState> = {}) => flat(buildAppMenu(t, { ...state, ...change }))
const off = (change: Partial<AppMenuState>) =>
  build(change)
    .filter((i) => i.disabled)
    .map((i) => i.id)

describe('buildAppMenu', () => {
  it('lists every page, the first nine with a shortcut', () => {
    const pages = build().filter((i) => i.id?.startsWith('go:'))
    expect(pages).toHaveLength(15)
    expect(pages.find((i) => i.id === 'go:dashboard')?.shortcut).toBe('CmdOrCtrl+1')
    expect(pages.find((i) => i.id === 'go:adopt')?.shortcut).toBe('CmdOrCtrl+9')
    expect(pages.find((i) => i.id === 'go:discover')?.shortcut).toBeUndefined()
    expect(pages.find((i) => i.id === 'go:collections')?.shortcut).toBe('CmdOrCtrl+4')
    expect(pages.find((i) => i.id === 'go:history')?.shortcut).toBeUndefined()
    expect(pages.find((i) => i.id === 'go:settings')?.shortcut).toBe('CmdOrCtrl+,')
  })

  it("leaves out pages this platform doesn't have", () => {
    const ids = build({ capabilities: { ...defaultCapabilities, hasAppStore: false } }).map((i) => i.id)
    expect(ids).not.toContain('go:appstore')
  })

  it('gives quit to mead, so it can leave the menu bar item running', () => {
    expect(build().find((i) => i.id === 'quit')).toEqual({ id: 'quit', label: 'menu.quit', shortcut: 'CmdOrCtrl+Q' })
    expect(build().some((i) => i.role === 'quit')).toBe(false)
  })

  it('never uses a shortcut twice', () => {
    const shortcuts = build().flatMap((i) => i.shortcut ?? [])
    expect(new Set(shortcuts).size).toBe(shortcuts.length)
  })

  it("turns off what can't be used right now", () => {
    expect(off({})).toEqual([])
    expect(off({ updating: true })).toEqual(['update'])
    expect(off({ canEnlargeText: false })).toEqual(['textBigger'])
    expect(off({ canShrinkText: false })).toEqual(['textSmaller'])
  })

  it('turns off every command behind a dialog, but not copy, quit or help', () => {
    const on = build({ dialogOpen: true }).filter((i) => i.id && !i.disabled)
    expect(on.map((i) => i.id)).toEqual(['quit', 'website', 'report'])
    expect(build({ dialogOpen: true }).find((i) => i.role === 'copy')?.disabled).toBeFalsy()
  })
})

it('finds the page a command goes to', () => {
  expect(viewForCommand('go:taps')).toBe('taps')
  expect(viewForCommand('go:nowhere')).toBeNull()
  expect(viewForCommand('refresh')).toBeNull()
})
