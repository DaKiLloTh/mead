import { beforeEach, expect, it, vi } from 'vitest'
import type { OutdatedPackage, UserData } from '../lib/api'

const setUpdates = vi.fn((_names: string[]) => Promise.resolve())
vi.mock('../lib/api', async (original) => ({
  ...(await original<typeof import('../lib/api')>()),
  api: { setUpdates: (names: string[]) => setUpdates(names) },
}))

import { outdatedSignal } from './OutdatedSignal'
import { startUpdateCount, updateCountSignal } from './UpdateCountSignal'
import { userDataSignal } from './UserDataContext'

const pkg = (name: string) => ({ name, isCask: false }) as OutdatedPackage
const outdated = (...names: string[]) => {
  outdatedSignal.value = { items: names.map(pkg), loading: false, error: null }
}

beforeEach(() => {
  userDataSignal.value = null
  outdated()
})

it('counts nothing before the first check', () => {
  outdatedSignal.value = { items: null, loading: true, error: null }
  expect(updateCountSignal.value).toBe(0)
})

it('leaves out snoozed packages until the snooze ends', () => {
  outdated('a', 'b', 'c')
  expect(updateCountSignal.value).toBe(3)
  const snoozed = (ms: number) => ({ snoozed: { 'formula:b': new Date(Date.now() + ms).toISOString() } }) as unknown
  userDataSignal.value = snoozed(60_000) as UserData
  expect(updateCountSignal.value).toBe(2)
  userDataSignal.value = snoozed(-60_000) as UserData
  expect(updateCountSignal.value).toBe(3)
})

it('leaves out packages held back by the wait', () => {
  outdatedSignal.value = {
    items: [pkg('a'), { ...pkg('b'), heldDays: 2 }, { ...pkg('c'), heldDays: 0 }],
    loading: false,
    error: null,
  }
  expect(updateCountSignal.value).toBe(2)
})

it('tells the Dock icon and menu bar when the updates change, and only then', async () => {
  outdatedSignal.value = { items: null, loading: true, error: null }
  startUpdateCount()
  expect(setUpdates).not.toHaveBeenCalled() // nothing checked yet
  outdated()
  startUpdateCount() // a second call adds nothing
  expect(setUpdates.mock.calls).toEqual([[[]]])
  outdated('a', 'b')
  outdated('a', 'b')
  outdated('a', 'c')
  expect(setUpdates.mock.calls).toEqual([[[]], [['a', 'b']], [['a', 'c']]])
  outdated()
  expect(setUpdates).toHaveBeenLastCalledWith([])

  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  setUpdates.mockRejectedValueOnce(new Error('nope'))
  outdated('a')
  await vi.waitFor(() => expect(log).toHaveBeenCalled())
  log.mockRestore()
})
