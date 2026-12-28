import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chatSignal, panelOpenSignal } from '../context/AssistantChatSignal'
import { viewRequestSignal } from '../context/NavigationSignal'
import { guideEntry } from '../lib/guide'
import { resetDemo, segments, startDemoTour, TOUR_TARGETS, type Segment } from './tour'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

const flat = (parts: Segment[]) => parts.flatMap((p) => (typeof p === 'function' ? [] : p))

describe('the tour script', () => {
  it('points only at controls the guide knows, in the views it shows', () => {
    expect(guideEntry(TOUR_TARGETS[0])?.view).toBe('updates')
    expect(guideEntry(TOUR_TARGETS[1])?.view).toBe('security')
    const points = flat(segments()).filter((s) => s.point)
    expect(points.map((s) => s.point)).toEqual([...TOUR_TARGETS])
  })

  it('asks the two questions and gets an answer to each', () => {
    const steps = flat(segments())
    expect(steps.filter((s) => s.type).map((s) => s.type)).toEqual([
      'How do I update everything?',
      'Is anything I have vulnerable?',
    ])
    expect(steps.filter((s) => s.reply).length).toBe(2)
  })

  it('takes about 15 seconds', () => {
    const typed = flat(segments()).reduce((ms, s) => ms + (s.type?.length ?? 0) * 35, 0)
    const waits = flat(segments()).reduce((ms, s) => ms + (s.waitMs ?? 0), 0)
    expect(typed + waits).toBeGreaterThan(7_000)
    expect(typed + waits).toBeLessThan(15_000)
  })

  it('holds the last pointer for good in a still frame', () => {
    const last = flat(segments({ still: true })).at(-1)
    expect(last?.waitMs).toBeGreaterThan(1e8)
  })
})

describe('resetDemo', () => {
  it('closes the chat, forgets the conversation and goes to the dashboard', () => {
    panelOpenSignal.value = true
    resetDemo()
    expect(panelOpenSignal.value).toBe(false)
    expect(chatSignal.value.items).toEqual([])
    expect(viewRequestSignal.value?.view).toBe('dashboard')
  })
})

describe('startDemoTour', () => {
  it('runs the segments in order and then stops, with no loop', async () => {
    const order: number[] = []
    const tour = startDemoTour([() => void order.push(1), () => void order.push(2)], { loop: false })
    await tour.done
    expect(order).toEqual([1, 2])
    expect(tour.loops.value).toBe(1)
  })

  it('starts again from a clean app when it loops', async () => {
    let runs = 0
    const tour = startDemoTour(
      [
        () => {
          runs++
          panelOpenSignal.value = true
          if (runs === 3) tour.stop()
        },
      ],
      { loop: true }
    )
    await tour.done
    expect(runs).toBe(3)
    expect(viewRequestSignal.value?.view).toBe('dashboard')
  })

  it('holds a running step while paused and goes on when played', async () => {
    const tour = startDemoTour([[{ type: 'Hello', send: true }]], { loop: false, speed: { typeMs: 20, chunkMs: 0 } })
    await vi.advanceTimersByTimeAsync(300)
    tour.setPaused(true)
    const typedAtPause = chatSignal.value.items.length
    await vi.advanceTimersByTimeAsync(5_000)
    expect(chatSignal.value.items.length).toBe(typedAtPause)
    expect(tour.loops.value).toBe(0)
    tour.setPaused(false)
    await vi.advanceTimersByTimeAsync(3_000)
    await tour.done
    expect(tour.loops.value).toBe(1)
    expect(chatSignal.value.items.some((i) => i.kind === 'user')).toBe(true)
  })

  it('starts the next segment paused if it was paused between two', async () => {
    const parts: Segment[] = [
      async () => {
        await Promise.resolve()
        tour.setPaused(true)
      },
      [{ type: 'x', send: true }],
    ]
    const tour = startDemoTour(parts, { loop: false, speed: { typeMs: 10, chunkMs: 0 } })
    await vi.advanceTimersByTimeAsync(3_000)
    expect(tour.loops.value).toBe(0)
    tour.setPaused(false)
    await vi.advanceTimersByTimeAsync(3_000)
    await tour.done
    expect(tour.loops.value).toBe(1)
  })
})
