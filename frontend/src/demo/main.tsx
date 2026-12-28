import { render } from 'preact'
import '../style.css'
import App from '../App'
import { initI18n } from '../i18n'
import { effect } from '@preact/signals'
import { jobsSignal, toastsSignal } from '../context/JobsContext'
import { callLog, DEMO_MESSAGE, setDemoNotifier } from './backend'
import { startDemoTour, segments, type DemoTour } from './tour'
import { pointingSignal } from '../context/GuideCursorSignal'

// The website demo (docs/demo.md): the real app on made-up data, in a 1280x800 window (launcher.html scales it to fit the page).
//   ?interactive=1  no tour: click around the fake data. Anything that would change something shows a toast.
//   postMessage "pause" / "play" from the page around it holds and resumes the tour.
//   prefers-reduced-motion: no loop, one still frame at the end.

const params = new URLSearchParams(location.search)
const interactive = params.has('interactive') && params.get('interactive') !== '0'
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches

function showToast(message: string) {
  const id = `demo-${Date.now()}`
  toastsSignal.value = [...toastsSignal.value, { id, type: 'info', message }]
  setTimeout(() => (toastsSignal.value = toastsSignal.value.filter((t) => t.id !== id)), 3500)
}

// Dark is what the site shows (vite.demo.config.ts forces the rest of it).
document.documentElement.dataset.theme = 'dark'
;(window as unknown as { __demo: unknown }).__demo = { calls: callLog }

// A pretend job finishes at once. It is not worth a row in the Activity bar.
effect(() => {
  if (jobsSignal.value.some((j) => j.title === DEMO_MESSAGE)) {
    queueMicrotask(() => (jobsSignal.value = jobsSignal.value.filter((j) => j.title !== DEMO_MESSAGE)))
  }
})

const mode = interactive ? 'interactive' : reduced ? 'still' : 'tour'
document.documentElement.dataset.demo = mode

if (!interactive) {
  // The tour runs by itself inside the website's page. It must not take focus from the visitor or scroll
  // the page around it, which focus() and scrollIntoView() do across a frame boundary.
  HTMLElement.prototype.focus = function () {}
  Element.prototype.scrollIntoView = function () {}
}

const root = document.getElementById('root')!
const stage = document.createElement('div')
Object.assign(stage.style, {
  position: 'absolute',
  inset: '0',
  overflow: 'hidden',
  // Hidden until the still frame is ready, so there is no flicker of the run up to it.
  visibility: mode === 'still' ? 'hidden' : 'visible',
})
root.append(stage)

let tour: DemoTour | null = null

window.addEventListener('message', (e) => {
  if (e.source !== window.parent) return
  if (e.data === 'pause') {
    tour?.setPaused(true)
    if (tour) document.documentElement.dataset.demoState = 'paused'
  } else if (e.data === 'play') {
    tour?.setPaused(false)
    if (tour) document.documentElement.dataset.demoState = 'running'
  }
})

setDemoNotifier(showToast)

void initI18n().finally(() => {
  render(<App />, stage)
  if (interactive) return
  // Let the app load its first view before the pointer looks for anything.
  setTimeout(() => {
    const fast = reduced ? { typeMs: 0, chunkMs: 0 } : undefined
    tour = startDemoTour(segments({ still: reduced }), { loop: !reduced, speed: fast })
    document.documentElement.dataset.demoState = 'running'
    // For the page's own tests: how many times the loop has gone round.
    const t = tour
    // For the page's own tests: every time the pointer's ring lands on its target, record "id|tip;".
    // A step only holds for a couple of seconds, so a test on a slow machine reads this record rather
    // than trying to catch the ring while it is on screen.
    effect(() => {
      const p = pointingSignal.value
      if (!p) return
      const started = Date.now()
      const look = setInterval(() => {
        const ring = document.querySelector('[data-testid="guide-ring"]')?.getBoundingClientRect()
        const el = document.querySelector(`[data-guide="${p.id}"]`)?.getBoundingClientRect()
        const inside =
          ring &&
          el &&
          el.width > 0 &&
          el.left >= ring.left - 1 &&
          el.right <= ring.right + 1 &&
          el.top >= ring.top - 1 &&
          el.bottom <= ring.bottom + 1
        if (inside || Date.now() - started > 4000) {
          clearInterval(look)
          if (inside) {
            const tip = document.querySelector('[data-testid="guide-tip"]')?.textContent ?? ''
            document.documentElement.dataset.demoLanded =
              (document.documentElement.dataset.demoLanded ?? '') + `${p.id}|${tip};`
            // What was on screen at that moment, so a slow test checks the step it saw land.
            const w = window as unknown as { __demoLanded?: Record<string, { chat: string; page: string }> }
            w.__demoLanded = w.__demoLanded ?? {}
            w.__demoLanded[p.id] ??= {
              chat: document.querySelector<HTMLElement>('#assistant-panel')?.innerText ?? '',
              page: document.body.innerText,
            }
          }
        }
      }, 50)
      return () => clearInterval(look)
    })
    effect(() => {
      document.documentElement.dataset.demoLoops = String(t.loops.value)
      // Which segment of the tour is running, so a test waits on the tour itself and not on the clock.
      document.documentElement.dataset.demoSegment = String(t.segment.value)
    })
    if (reduced) {
      // The last segment is the pointer holding for good. Show the frame when it lands.
      const poll = setInterval(() => {
        if (
          tour &&
          tour.segment.value === segments().length - 1 &&
          document.querySelector('.guide-cursor:popover-open')
        ) {
          clearInterval(poll)
          setTimeout(() => (stage.style.visibility = 'visible'), 1200)
        }
      }, 100)
    }
  }, 600)
})
