// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/preact'
import { useRowBusy, type RowBusy } from './useRowBusy'

function grab(): RowBusy {
  let busy!: RowBusy
  function Probe() {
    busy = useRowBusy()
    return <p>{['a', 'b'].map((k) => (busy.has(k) ? `${k}:busy` : `${k}:idle`)).join(' ')}</p>
  }
  render(<Probe />)
  return busy
}

function defer() {
  let done!: () => void
  const promise = new Promise<void>((r) => (done = r))
  return { promise, done }
}

describe('useRowBusy', () => {
  it('keeps a row busy until its own work ends, however many others start and end', async () => {
    const busy = grab()
    const a = defer()
    const b = defer()
    const first = busy.track('a', () => a.promise)
    const second = busy.track('b', () => b.promise)
    expect(busy.has('a')).toBe(true)
    expect(busy.has('b')).toBe(true)
    b.done()
    await second
    expect(busy.has('b')).toBe(false)
    expect(busy.has('a')).toBe(true)
    a.done()
    await first
    expect(busy.has('a')).toBe(false)
  })

  it('keeps a row busy while two changes to it are under way', async () => {
    const busy = grab()
    const one = defer()
    const two = defer()
    const first = busy.track('a', () => one.promise)
    const second = busy.track('a', () => two.promise)
    one.done()
    await first
    expect(busy.has('a')).toBe(true)
    two.done()
    await second
    expect(busy.has('a')).toBe(false)
  })

  it('lets go of a row when its work throws, and passes the error on', async () => {
    const busy = grab()
    await expect(busy.track('a', () => Promise.reject(new Error('boom')))).rejects.toThrow('boom')
    expect(busy.has('a')).toBe(false)
  })

  it('returns what the work returns', async () => {
    expect(await grab().track('a', () => Promise.resolve(42))).toBe(42)
  })
})
