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
  answerInstall(null)
  forgetInstallPreviews()
  api.previewInstall.mockReset()
})

describe('confirmInstall', () => {
  it('opens for the package and resolves with the options chosen', async () => {
    const asked = confirmInstall('zbar', false)
    expect(pendingInstall.value).toMatchObject({ name: 'zbar', isCask: false, command: 'install' })
    answerInstall({ options: ['build-from-source'] })
    await expect(asked).resolves.toEqual({ options: ['build-from-source'] })
    expect(pendingInstall.value).toBeNull()
  })

  it('resolves with no options when none were chosen', async () => {
    const asked = confirmInstall('zbar', false)
    answerInstall({ options: [] })
    await expect(asked).resolves.toEqual({ options: [] })
  })

  it('can be a reinstall', () => {
    void confirmInstall('zbar', false, 'reinstall')
    expect(pendingInstall.value).toMatchObject({ command: 'reinstall' })
  })

  it('says no when cancelled', async () => {
    const asked = confirmInstall('zbar', true)
    answerInstall(null)
    await expect(asked).resolves.toBeNull()
  })

  it('answers an earlier one with no when another opens', async () => {
    const first = confirmInstall('a', false)
    const second = confirmInstall('b', false)
    await expect(first).resolves.toBeNull()
    expect(pendingInstall.value?.name).toBe('b')
    answerInstall({ options: [] })
    await expect(second).resolves.toEqual({ options: [] })
  })

  it('does nothing when nothing is open', () => {
    expect(() => answerInstall({ options: [] })).not.toThrow()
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
