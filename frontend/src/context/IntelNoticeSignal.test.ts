import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ intelNotice: vi.fn(), dismissIntelNotice: vi.fn() }))
vi.mock('../lib/api', () => ({ api }))

import { dismissIntelNotice, intelNoticeSignal, startIntelNoticeLoad } from './IntelNoticeSignal'

beforeEach(() => {
  intelNoticeSignal.value = false
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('IntelNoticeSignal', () => {
  it('shows the notice when the backend says to', async () => {
    api.intelNotice.mockResolvedValue(true)
    startIntelNoticeLoad()
    await vi.waitFor(() => expect(intelNoticeSignal.value).toBe(true))
  })

  it('stays hidden when the backend says not to, or fails', async () => {
    api.intelNotice.mockResolvedValue(false)
    startIntelNoticeLoad()
    await Promise.resolve()
    expect(intelNoticeSignal.value).toBe(false)
    api.intelNotice.mockRejectedValue(new Error('boom'))
    startIntelNoticeLoad()
    await vi.waitFor(() => expect(console.error).toHaveBeenCalled())
    expect(intelNoticeSignal.value).toBe(false)
  })

  it('hides on dismiss and saves it', () => {
    api.dismissIntelNotice.mockResolvedValue(undefined)
    intelNoticeSignal.value = true
    dismissIntelNotice()
    expect(intelNoticeSignal.value).toBe(false)
    expect(api.dismissIntelNotice).toHaveBeenCalledTimes(1)
  })

  it('still hides when saving fails', async () => {
    api.dismissIntelNotice.mockRejectedValue(new Error('disk'))
    intelNoticeSignal.value = true
    dismissIntelNotice()
    expect(intelNoticeSignal.value).toBe(false)
    await vi.waitFor(() => expect(console.error).toHaveBeenCalled())
  })
})
