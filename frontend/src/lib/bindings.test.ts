import { describe, expect, it, vi } from 'vitest'
import { adapt } from './bindings'

describe('adapt', () => {
  it('passes arguments and results through', async () => {
    const Add = vi.fn(async (a: number, b: number) => a + b)
    expect(await adapt({ Add }).Add(1, 2)).toBe(3)
    expect(Add).toHaveBeenCalledWith(1, 2)
  })

  it("rejects with the error's text", async () => {
    const Fail = () => Promise.reject(new Error('brew is missing'))
    await expect(adapt({ Fail }).Fail()).rejects.toBe('brew is missing')
  })

  it('leaves anything else that was thrown alone', async () => {
    const Fail = () => Promise.reject('plain')
    await expect(adapt({ Fail }).Fail()).rejects.toBe('plain')
  })
})
