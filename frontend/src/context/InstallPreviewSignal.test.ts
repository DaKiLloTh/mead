// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { api } = vi.hoisted(() => ({ api: { previewInstall: vi.fn() } }))
vi.mock('../lib/api', () => ({ api }))

import {
  answerInstall,
  confirmInstall,
  forgetInstallPreviews,
  loadInstallPreview,
  pendingInstall,
} from './InstallPreviewSignal'

beforeEach(() => {
  answerInstall(false)
  forgetInstallPreviews()
  api.previewInstall.mockReset()
})

describe('confirmInstall', () => {
  it('opens for the package and resolves with the answer', async () => {
    const asked = confirmInstall('zbar', false)
    expect(pendingInstall.value).toMatchObject({ name: 'zbar', isCask: false })
    answerInstall(true)
    await expect(asked).resolves.toBe(true)
    expect(pendingInstall.value).toBeNull()
  })

  it('says no when cancelled', async () => {
    const asked = confirmInstall('zbar', true)
    answerInstall(false)
    await expect(asked).resolves.toBe(false)
  })

  it('answers an earlier one with no when another opens', async () => {
    const first = confirmInstall('a', false)
    const second = confirmInstall('b', false)
    await expect(first).resolves.toBe(false)
    expect(pendingInstall.value?.name).toBe('b')
    answerInstall(true)
    await expect(second).resolves.toBe(true)
  })

  it('does nothing when nothing is open', () => {
    expect(() => answerInstall(true)).not.toThrow()
  })
})

describe('loadInstallPreview', () => {
  it('asks once for the same package and reuses the answer', async () => {
    api.previewInstall.mockResolvedValue({ items: [] })
    const [a, b] = [loadInstallPreview('zbar', false), loadInstallPreview('zbar', false)]
    expect(a).toBe(b)
    await a
    await loadInstallPreview('zbar', false)
    expect(api.previewInstall).toHaveBeenCalledOnce()
    expect(api.previewInstall).toHaveBeenCalledWith('zbar', false)
  })

  it('keeps a formula and a cask of the same name apart', async () => {
    api.previewInstall.mockResolvedValue({ items: [] })
    await loadInstallPreview('x', false)
    await loadInstallPreview('x', true)
    expect(api.previewInstall).toHaveBeenCalledTimes(2)
  })

  it('does not keep a failure, so the next ask tries again', async () => {
    api.previewInstall.mockRejectedValueOnce('offline').mockResolvedValueOnce({ items: [] })
    await expect(loadInstallPreview('zbar', false)).rejects.toBe('offline')
    await Promise.resolve()
    await expect(loadInstallPreview('zbar', false)).resolves.toEqual({ items: [] })
    expect(api.previewInstall).toHaveBeenCalledTimes(2)
  })

  it('asks again after two minutes', async () => {
    vi.useFakeTimers()
    try {
      api.previewInstall.mockResolvedValue({ items: [] })
      await loadInstallPreview('zbar', false)
      vi.advanceTimersByTime(2 * 60 * 1000 + 1)
      await loadInstallPreview('zbar', false)
      expect(api.previewInstall).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })
})
