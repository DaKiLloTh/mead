import { signal } from '@preact/signals'
import { runTour, prepareScriptedChat, type TourHandle, type TourStep } from '../context/GuideTour'
import { chatSignal, panelOpenSignal } from '../context/AssistantChatSignal'
import { requestView } from '../context/NavigationSignal'
import { initialVulnScanState, scanVulnerabilities, vulnScanSignal } from '../context/VulnScanSignal'
import { dismissPointer } from '../context/GuideCursorSignal'
import { emptyChat } from '../lib/assistantChat'

// The scripted tour the website shows (docs/demo.md), about 15 seconds, then it starts again.
// Meadow answers two questions and points; she never clicks. The app is the real one, with made-up data.

export type Segment = TourStep[] | (() => Promise<void> | void)

/** Where the pointer lands at the end of each question, for the tests. */
export const TOUR_TARGETS = ['updates-upgrade-all', 'security-row-upgrade'] as const

const ANSWER_UPDATES =
  'Open Updates and press Upgrade all. Six packages are behind, and I will ask before anything is changed.'
const ANSWER_SECURITY =
  'Two packages have open advisories, openssl@3 and curl. Both have a fixed version. Here they are.'

export function segments(opts: { still?: boolean } = {}): Segment[] {
  // A still frame ends on the pointer and stays there.
  const hold = opts.still ? 1e9 : undefined
  return [
    [{ openView: 'dashboard', waitMs: 700 }],
    [
      { type: 'How do I update everything?', send: true },
      { reply: ANSWER_UPDATES, waitMs: 500 },
    ],
    [{ point: TOUR_TARGETS[0], tip: 'Upgrade all', waitMs: opts.still ? 800 : 2600 }],
    [
      { type: 'Is anything I have vulnerable?', send: true },
      { reply: ANSWER_SECURITY, waitMs: 400 },
    ],
    [{ openView: 'security', waitMs: 500 }],
    async () => {
      await scanVulnerabilities()
      // The table settles into its rows before the pointer measures them.
      await new Promise((r) => setTimeout(r, 600))
    },
    [{ point: TOUR_TARGETS[1], tip: 'Upgrade to the fixed version', waitMs: hold ?? 2800 }],
  ]
}

/** Puts the app back as it was at the start of the loop. */
export function resetDemo() {
  dismissPointer()
  panelOpenSignal.value = false
  chatSignal.value = emptyChat
  vulnScanSignal.value = initialVulnScanState
  requestView('dashboard')
  prepareScriptedChat()
}

export interface DemoTour {
  /** 'play' or 'pause', from the page around the iframe. */
  setPaused: (paused: boolean) => void
  stop: () => void
  /** Which segment is running, for the page's own tests. */
  segment: { readonly value: number }
  loops: { readonly value: number }
  done: Promise<void>
}

/**
 * Runs the segments in order. With loop it resets and starts again at the end. Pausing holds the running
 * segment where it is, and the next one starts paused too.
 */
export function startDemoTour(
  parts: Segment[],
  opts: { loop: boolean; speed?: { typeMs: number; chunkMs: number } }
): DemoTour {
  let paused = false
  let stopped = false
  let handle: TourHandle | null = null
  const segment = signal(-1)
  const loops = signal(0)

  const run = async () => {
    do {
      resetDemo()
      for (let i = 0; i < parts.length && !stopped; i++) {
        segment.value = i
        const part = parts[i]
        if (typeof part === 'function') {
          await part()
          continue
        }
        handle = runTour(part, opts.speed)
        if (paused) handle.pause()
        if ((await handle.done) === 'cancelled') return
      }
      loops.value++
    } while (opts.loop && !stopped)
  }

  return {
    setPaused(next) {
      paused = next
      if (next) handle?.pause()
      else handle?.resume()
    },
    stop() {
      stopped = true
      handle?.cancel()
    },
    segment,
    loops,
    done: run(),
  }
}
