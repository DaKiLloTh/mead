import { beforeEach, expect, it, vi } from 'vitest'
import type { OutdatedPackage, UserData } from '../lib/api'

const setUpdateCount = vi.fn((_count: number) => Promise.resolve())
vi.mock('../lib/api', async (original) => ({
  ...(await original<typeof import('../lib/api')>()),
  api: { setUpdateCount: (n: number) => setUpdateCount(n) },
}))

import { outdatedSignal } from './OutdatedSignal'
import { startDockBadge, updateCountSignal } from './UpdateCountSignal'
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

it('tells the Dock icon when the number changes, and only then', async () => {
  startDockBadge()
  startDockBadge() // a second call adds nothing
  expect(setUpdateCount.mock.calls).toEqual([[0]])
  outdated('a', 'b')
  outdated('a', 'c')
  expect(setUpdateCount.mock.calls).toEqual([[0], [2]])
  outdated()
  expect(setUpdateCount).toHaveBeenLastCalledWith(0)

  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  setUpdateCount.mockRejectedValueOnce(new Error('nope'))
  outdated('a')
  await vi.waitFor(() => expect(log).toHaveBeenCalled())
  log.mockRestore()
})
