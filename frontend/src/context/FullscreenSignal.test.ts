// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'

const isFullscreen = vi.hoisted(() => vi.fn())
vi.mock('@wailsio/runtime', () => ({ Window: { IsFullscreen: isFullscreen } }))

import { fullscreenSignal, startFullscreenTracking } from './FullscreenSignal'

it('follows the window in and out of full screen', async () => {
  isFullscreen.mockResolvedValue(false)
  startFullscreenTracking()
  startFullscreenTracking() // a second call adds nothing
  expect(isFullscreen).toHaveBeenCalledTimes(1)

  isFullscreen.mockResolvedValue(true)
  window.dispatchEvent(new Event('resize'))
  await vi.waitFor(() => expect(fullscreenSignal.value).toBe(true))
  expect(isFullscreen).toHaveBeenCalledTimes(2)

  isFullscreen.mockResolvedValue(false)
  window.dispatchEvent(new Event('resize'))
  await vi.waitFor(() => expect(fullscreenSignal.value).toBe(false))
})
