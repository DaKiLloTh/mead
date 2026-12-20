// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest'
import { capabilitiesSignal } from '../context/CapabilitiesSignal'
import { defaultCapabilities } from '../context/capabilitiesCache'

const { on, show } = vi.hoisted(() => ({ on: vi.fn(), show: vi.fn() }))
vi.mock('@wailsio/runtime', () => ({ Events: { On: on } }))
vi.mock('./api', () => ({ api: { showContextMenu: show } }))

import { showContextMenu } from './contextMenu'

const rightClick = () => new MouseEvent('contextmenu', { cancelable: true, clientX: 30, clientY: 40 })
const setNative = (hasNativeMenus: boolean) => {
  capabilitiesSignal.value = { caps: { ...defaultCapabilities, hasNativeMenus }, loading: false, error: null }
}

beforeEach(() => {
  show.mockReset().mockResolvedValue(undefined)
})

it("leaves the page's own menu alone where there are no native ones", () => {
  setNative(false)
  const event = rightClick()
  showContextMenu(event, [{ label: 'Pin', run: vi.fn() }])
  expect(event.defaultPrevented).toBe(false)
  expect(show).not.toHaveBeenCalled()
})

it('opens at the pointer and runs the chosen action of the latest menu', () => {
  setNative(true)
  const first = vi.fn()
  const second = vi.fn()
  showContextMenu(rightClick(), [{ label: 'Old', run: first }])
  const event = rightClick()
  showContextMenu(event, [
    { label: 'Pin', run: first, disabled: true },
    { label: 'Uninstall', run: second },
  ])
  expect(event.defaultPrevented).toBe(true)
  expect(show).toHaveBeenLastCalledWith(
    [
      { id: '0', label: 'Pin', disabled: true },
      { id: '1', label: 'Uninstall', disabled: undefined },
    ],
    30,
    40
  )
  expect(on).toHaveBeenCalledOnce()
  on.mock.calls[0][1]({ data: '1' })
  expect(second).toHaveBeenCalledOnce()
  expect(first).not.toHaveBeenCalled()
})

it('logs a failure', async () => {
  setNative(true)
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  show.mockRejectedValue(new Error('nope'))
  showContextMenu(rightClick(), [])
  await vi.waitFor(() => expect(log).toHaveBeenCalled())
  log.mockRestore()
})
