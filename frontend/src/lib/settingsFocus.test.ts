// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { focusSetting, settingControl } from './settingsFocus'

function page(html: string) {
  document.body.innerHTML = `<div id="root">${html}</div>`
  return document.getElementById('root')!
}
const q = (id: string) => document.querySelector<HTMLElement>(`[data-guide="${id}"]`)!

beforeEach(() => {
  vi.useFakeTimers()
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(() => vi.useRealTimers())

describe('settingControl', () => {
  it('takes the element itself, the marked control, or the first usable one', () => {
    page(`
      <button data-guide="self">x</button>
      <button data-guide="off" disabled>x</button>
      <div data-guide="marked"><input id="a" /><input id="b" data-settings-focus /></div>
      <div data-guide="first"><button data-settings-info>i</button><select disabled></select><input id="c" /></div>
      <div data-guide="none"><p>words</p></div>`)
    expect(settingControl(q('self'))).toBe(q('self'))
    expect(settingControl(q('off'))).toBeNull()
    expect(settingControl(q('marked'))?.id).toBe('b')
    expect(settingControl(q('first'))?.id).toBe('c')
    expect(settingControl(q('none'))).toBeNull()
  })
})

describe('focusSetting', () => {
  it('waits for a card that is still loading', () => {
    const root = page('<div data-guide="card"></div>')
    const done = vi.fn()
    focusSetting(root, 'card', done)
    vi.advanceTimersByTime(120)
    expect(done).not.toHaveBeenCalled()
    q('card').innerHTML = '<input id="late" />'
    vi.advanceTimersByTime(60)
    expect(document.activeElement?.id).toBe('late')
    expect(done).toHaveBeenCalledOnce()
  })

  it('settles on the card when no control turns up', () => {
    const root = page('<div data-guide="card">words</div>')
    const done = vi.fn()
    focusSetting(root, 'card', done)
    vi.advanceTimersByTime(3000)
    expect(document.activeElement).toBe(q('card'))
    expect(done).toHaveBeenCalledOnce()
  })

  it('gives up on a setting that is not there', () => {
    const done = vi.fn()
    focusSetting(page(''), 'missing', done)
    vi.advanceTimersByTime(3000)
    expect(done).toHaveBeenCalledOnce()
  })

  it('can be cancelled, and does nothing for a page that has gone', () => {
    const root = page('<input data-guide="card" />')
    const done = vi.fn()
    focusSetting(root, 'card', done)()
    vi.advanceTimersByTime(100)
    focusSetting(root, 'card', done)
    root.remove()
    vi.advanceTimersByTime(100)
    expect(done).not.toHaveBeenCalled()
  })
})
