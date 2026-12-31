import { beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ api: { houseRules: vi.fn(), setHouseRules: vi.fn() }, requestView: vi.fn() }))
vi.mock('../lib/api', () => ({ api: m.api }))
vi.mock('./NavigationSignal', () => ({ requestView: m.requestView }))

import {
  houseRulesErrorSignal,
  houseRulesInUseSignal,
  houseRulesSignal,
  loadHouseRules,
  resetHouseRulesForTests,
  saveHouseRules,
  showHouseRules,
} from './HouseRulesSignal'
import { settingsTargetSignal } from './SettingsSignal'

const state = (rules: string[] | null, on = true) => ({ rules, on, maxRules: 20, maxLength: 200 })

beforeEach(() => {
  vi.resetAllMocks()
  resetHouseRulesForTests()
})

it('loads the rules, treating a missing list as empty', async () => {
  m.api.houseRules.mockResolvedValue(state(['a', 'b']))
  await loadHouseRules()
  expect(houseRulesSignal.value.rules).toEqual(['a', 'b'])
  m.api.houseRules.mockResolvedValue(state(null))
  await loadHouseRules()
  expect(houseRulesSignal.value.rules).toEqual([])
})

it('keeps what it had when loading fails', async () => {
  m.api.houseRules.mockResolvedValue(state(['a']))
  await loadHouseRules()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  m.api.houseRules.mockRejectedValue(new Error('no'))
  await loadHouseRules()
  expect(houseRulesSignal.value.rules).toEqual(['a'])
})

it('says how many rules are in use: none while they are off', async () => {
  m.api.houseRules.mockResolvedValue(state(['a', 'b', 'c']))
  await loadHouseRules()
  expect(houseRulesInUseSignal.value).toBe(3)
  m.api.houseRules.mockResolvedValue(state(['a', 'b', 'c'], false))
  await loadHouseRules()
  expect(houseRulesInUseSignal.value).toBe(0)
})

it('saves and takes the answer from the Go side', async () => {
  m.api.setHouseRules.mockResolvedValue(state(['clean']))
  expect(await saveHouseRules([' clean '], true)).toBe(true)
  expect(m.api.setHouseRules).toHaveBeenCalledWith([' clean '], true)
  expect(houseRulesSignal.value.rules).toEqual(['clean'])
  expect(houseRulesErrorSignal.value).toBeNull()
})

it('shows why a save was refused and leaves the list alone', async () => {
  m.api.setHouseRules.mockResolvedValue(state(['kept']))
  await saveHouseRules(['kept'], true)
  m.api.setHouseRules.mockRejectedValue('a rule can have 200 characters at most')
  expect(await saveHouseRules(['x'], true)).toBe(false)
  expect(houseRulesErrorSignal.value).toContain('200 characters')
  expect(houseRulesSignal.value.rules).toEqual(['kept'])
})

it('opens Settings at the house rules', () => {
  showHouseRules()
  showHouseRules()
  expect(m.requestView).toHaveBeenCalledWith('settings')
  expect(settingsTargetSignal.value?.id).toBe('settings-house-rules')
})

it('does not let a load answered after a save put the old list back', async () => {
  let answer: (v: ReturnType<typeof state>) => void = () => {}
  m.api.houseRules.mockReturnValue(new Promise((r) => (answer = r)))
  const loading = loadHouseRules()
  m.api.setHouseRules.mockResolvedValue(state(['saved']))
  await saveHouseRules(['saved'], true)
  answer(state([]))
  await loading
  expect(houseRulesSignal.value.rules).toEqual(['saved'])
})
