// The demo's Meadow for the interactive page: one made-up assistant that answers with a short canned reply, so
// the chat button opens a panel that works (the tour in tour.ts scripts its own, and never calls these).
import { emitEvent } from './runtime'

export const demoAgent = { id: 'demo', name: 'Demo assistant', path: '', source: '' }

type Ev = { seq: number; type: string; text?: string; state?: string; stopReason?: string }
let events: Ev[] = []
let state = 'off'
let timers: ReturnType<typeof setTimeout>[] = []

function push(ev: Omit<Ev, 'seq'>) {
  const e = { ...ev, seq: events.length + 1 }
  events.push(e)
  if (e.type === 'state') state = e.state!
  emitEvent('assistant:event', e)
}

export function chat() {
  return { state, agent: state === 'off' ? '' : demoAgent.id, agentName: state === 'off' ? '' : demoAgent.name, events }
}

export function start() {
  if (state === 'off') push({ type: 'state', state: 'ready' })
}

const answers: [RegExp, string][] = [
  [
    /updat|upgrad|outdated/i,
    'Open Updates and press Upgrade all. Six packages are behind, and I will ask before anything is changed.',
  ],
  [
    /vulnerab|secur|advisor|cve/i,
    'Two packages have open advisories, openssl@3 and curl. Both have a fixed version. Open Security to see them.',
  ],
]
const fallback =
  'This is a demo, so I only have a few canned answers. Try asking how to update everything, or whether anything you have is vulnerable.'

export function ask(text: string) {
  if (state === 'busy') return
  const reply = (answers.find(([re]) => re.test(text)) ?? [null, fallback])[1]
  push({ type: 'user', text })
  push({ type: 'state', state: 'busy' })
  const words = reply.split(/(?<=\s)/)
  words.forEach((w, i) => timers.push(setTimeout(() => push({ type: 'message', text: w }), 400 + i * 45)))
  timers.push(
    setTimeout(
      () => {
        push({ type: 'done', stopReason: 'end_turn' })
        push({ type: 'state', state: 'ready' })
        timers = []
      },
      400 + words.length * 45 + 100
    )
  )
}

export function cancel() {
  if (state !== 'busy') return
  timers.forEach(clearTimeout)
  timers = []
  push({ type: 'done', stopReason: 'cancelled' })
  push({ type: 'state', state: 'ready' })
}

export function stop() {
  timers.forEach(clearTimeout)
  timers = []
  events = []
  state = 'off'
}
