import { signal } from '@preact/signals'
import { WindowIsFullscreen } from '../../wailsjs/runtime'

/** Whether the window is full screen, where macOS hides the traffic lights. */
export const fullscreenSignal = signal(false)

let started = false

/** Keeps fullscreenSignal current. Called once from App on mount. */
export function startFullscreenTracking() {
  if (started) return
  started = true
  // Entering and leaving full screen both resize the window.
  const update = () => {
    WindowIsFullscreen()
      .then((on) => (fullscreenSignal.value = on))
      .catch(() => {})
  }
  window.addEventListener('resize', update)
  update()
}
