// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  setupCheck: vi.fn(),
  setupChecklistSeen: vi.fn(),
  markSetupChecklistSeen: vi.fn(),
}))
vi.mock('../lib/api', () => ({ api }))

import {
  closeSetupChecklist,
  loadSetup,
  openSetupChecklist,
  setupChecklistOpenSignal,
  setupErrorSignal,
  setupLoadingSignal,
  setupReportSignal,
  startSetupChecklist,
} from './SetupSignal'
import { setupFine, setupTroubled } from '../test/setupFixtures'

beforeEach(() => {
  vi.resetAllMocks()
  setupReportSignal.value = null
  setupErrorSignal.value = null
  setupChecklistOpenSignal.value = false
  api.markSetupChecklistSeen.mockResolvedValue(undefined)
})

describe('loadSetup', () => {
  it('keeps the answer and clears an earlier error', async () => {
    setupErrorSignal.value = 'old'
    api.setupCheck.mockResolvedValue(setupFine)
    await loadSetup()
    expect(setupReportSignal.value).toEqual(setupFine)
    expect(setupErrorSignal.value).toBeNull()
    expect(setupLoadingSignal.value).toBe(false)
  })

  it('shares one check between callers that ask while it runs', async () => {
    let finish: (r: unknown) => void = () => {}
    api.setupCheck.mockReturnValue(new Promise((r) => (finish = r)))
    const a = loadSetup()
    const b = loadSetup()
    expect(setupLoadingSignal.value).toBe(true)
    finish(setupFine)
    await Promise.all([a, b])
    expect(api.setupCheck).toHaveBeenCalledTimes(1)
  })

  it('keeps the error and the last answer when a check fails', async () => {
    api.setupCheck.mockResolvedValueOnce(setupFine).mockRejectedValueOnce('boom')
    await loadSetup()
    await loadSetup()
    expect(setupErrorSignal.value).toBe('boom')
    expect(setupReportSignal.value).toEqual(setupFine)
  })
})

describe('startSetupChecklist', () => {
  it('opens the checklist when something needs a look and it was never shown', async () => {
    api.setupChecklistSeen.mockResolvedValue(false)
    api.setupCheck.mockResolvedValue(setupTroubled)
    await startSetupChecklist()
    expect(setupChecklistOpenSignal.value).toBe(true)
  })

  it('stays closed, and is tried again next time, when everything is fine', async () => {
    api.setupChecklistSeen.mockResolvedValue(false)
    api.setupCheck.mockResolvedValue(setupFine)
    await startSetupChecklist()
    expect(setupChecklistOpenSignal.value).toBe(false)
    expect(api.markSetupChecklistSeen).not.toHaveBeenCalled()
  })

  it('does not even check once it was shown', async () => {
    api.setupChecklistSeen.mockResolvedValue(true)
    await startSetupChecklist()
    expect(api.setupCheck).not.toHaveBeenCalled()
    expect(setupChecklistOpenSignal.value).toBe(false)
  })

  it('stays closed when it cannot ask', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    api.setupChecklistSeen.mockRejectedValue(new Error('no'))
    await startSetupChecklist()
    expect(setupChecklistOpenSignal.value).toBe(false)
    expect(error).toHaveBeenCalled()
  })

  it('stays closed when the check fails', async () => {
    api.setupChecklistSeen.mockResolvedValue(false)
    api.setupCheck.mockRejectedValue('boom')
    await startSetupChecklist()
    expect(setupChecklistOpenSignal.value).toBe(false)
    expect(setupErrorSignal.value).toBe('boom')
  })
})

describe('the checklist from elsewhere', () => {
  it('opens and checks if there is no answer yet', async () => {
    api.setupCheck.mockResolvedValue(setupFine)
    openSetupChecklist()
    expect(setupChecklistOpenSignal.value).toBe(true)
    await vi.waitFor(() => expect(setupReportSignal.value).toEqual(setupFine))
  })

  it('opens without checking again when there is an answer', () => {
    setupReportSignal.value = setupFine
    openSetupChecklist()
    expect(api.setupCheck).not.toHaveBeenCalled()
  })

  it('closing it remembers it was shown', () => {
    setupChecklistOpenSignal.value = true
    closeSetupChecklist()
    expect(setupChecklistOpenSignal.value).toBe(false)
    expect(api.markSetupChecklistSeen).toHaveBeenCalled()
  })

  it('closing it survives a failed save', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    api.markSetupChecklistSeen.mockRejectedValue(new Error('disk'))
    closeSetupChecklist()
    await vi.waitFor(() => expect(error).toHaveBeenCalled())
    expect(setupChecklistOpenSignal.value).toBe(false)
  })
})
