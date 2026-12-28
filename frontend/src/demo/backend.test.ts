import { readFileSync } from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { callFake, callLog, DEMO_MESSAGE, fakeMethods, methodID, setDemoNotifier } from './backend'
import { emitEvent } from './runtime'
import { outdated, packages, services, vulnerabilities } from './data'

vi.mock('./runtime', () => ({ emitEvent: vi.fn() }))

// What the generated bindings export: each method with the id Wails calls it by.
const bindingsFile = path.resolve(__dirname, '../../bindings/mead/internal/app/app.ts')
const bound = [
  ...readFileSync(bindingsFile, 'utf8').matchAll(/export function (\w+)\([^\n]*\n\s*return \$Call\.ByID\((\d+)/g),
].map((m) => ({ name: m[1], id: Number(m[2]) }))

const all = [...fakeMethods.reads, ...fakeMethods.silent, ...fakeMethods.changing]

describe('the demo backend covers every binding', () => {
  it('finds the bindings', () => {
    expect(bound.length).toBe(all.length)
  })

  it('computes the same id Wails does', () => {
    for (const { name, id } of bound) expect(methodID(name), name).toBe(id)
  })

  it('has a fake for every method the app can call', () => {
    const missing = bound.map((b) => b.name).filter((n) => !all.includes(n))
    expect(missing).toEqual([])
  })

  it('has no fake for a method that does not exist', () => {
    const names = new Set(bound.map((b) => b.name))
    expect(all.filter((n) => !names.has(n))).toEqual([])
  })

  it('files each method under one kind only', () => {
    expect(new Set(all).size).toBe(all.length)
  })

  it('answers every read without failing', async () => {
    for (const name of fakeMethods.reads) {
      // Try it checks what it is given, as the real one does. Its own tests below call it properly.
      if (name === 'TryRun') continue
      await callFake(methodID(name), ['node', false])
    }
  })

  it('rejects a method it does not know', async () => {
    await expect(callFake(1, [])).rejects.toThrow('no answer')
  })
})

describe('changing something in the demo', () => {
  const notify = vi.fn()
  beforeEach(() => {
    notify.mockClear()
    vi.mocked(emitEvent).mockClear()
    setDemoNotifier(notify)
    vi.useFakeTimers()
    vi.setSystemTime(Date.now() + 10_000)
  })

  it('shows the demo toast and finishes as a job that worked', async () => {
    const id = await callFake(methodID('Upgrade'), ['node', false])
    expect(typeof id).toBe('string')
    expect(notify).toHaveBeenCalledWith(DEMO_MESSAGE)
    const events = vi.mocked(emitEvent).mock.calls
    expect(events[0][0]).toBe('job:start')
    expect(events[1]).toEqual(['job:done', { id, success: true, exitCode: 0 }])
    expect(callLog.at(-1)).toEqual({ name: 'Upgrade', kind: 'changing' })
  })

  it('shows one toast for a burst of calls', async () => {
    await callFake(methodID('Pin'), ['node', false])
    await callFake(methodID('Unpin'), ['node', false])
    expect(notify).toHaveBeenCalledTimes(1)
  })

  it('says nothing for window chores', async () => {
    await callFake(methodID('SetToolbar'), [{}])
    expect(notify).not.toHaveBeenCalled()
    expect(emitEvent).not.toHaveBeenCalled()
  })
})

describe('the made-up data', () => {
  it('is a few dozen packages, formulae and casks', () => {
    expect(packages.length).toBeGreaterThanOrEqual(30)
    expect(packages.some((p) => p.isCask)).toBe(true)
    expect(packages.some((p) => !p.isCask)).toBe(true)
    expect(new Set(packages.map((p) => p.name)).size).toBe(packages.length)
  })

  it('has some outdated packages, and what is outdated is marked so', () => {
    expect(outdated.length).toBeGreaterThan(2)
    for (const o of outdated) expect(packages.find((p) => p.name === o.name)?.outdated).toBe(true)
    for (const p of packages.filter((p) => p.outdated)) expect(p.installedVersion).not.toBe(p.version)
  })

  it('has two vulnerabilities, one deprecated package and services', () => {
    expect(vulnerabilities.flatMap((v) => v.open)).toHaveLength(2)
    expect(packages.filter((p) => p.deprecated)).toHaveLength(1)
    expect(services.length).toBeGreaterThan(0)
  })

  it('names no real person or machine', () => {
    const text = JSON.stringify({ packages, services, vulnerabilities })
    expect(text).not.toMatch(/danthomas|dakiloth/i)
  })
})

describe('Try it and the chat in the demo', () => {
  const call = (name: string, ...args: unknown[]) => callFake(methodID(name), args)
  beforeEach(() => {
    vi.useFakeTimers()
    vi.mocked(emitEvent).mockClear()
    setDemoNotifier(vi.fn())
  })

  it('answers Try it from the fields, and Run ends with output and done, with no toast', async () => {
    const notify = vi.fn()
    setDemoNotifier(notify)
    const plan = (await call('TryPlan', 'ripgrep', '', '--version', false)) as { display: string; command: string }
    expect(plan.command).toBe('rg')
    expect(plan.display).toContain('-- rg --version')
    await call('TryRun', 'try-demo0001', 'ripgrep', '', '--version', false)
    vi.runAllTimers()
    const names = vi.mocked(emitEvent).mock.calls.map((c) => c[0])
    expect(names.at(-1)).toBe('try:done')
    expect(names).toContain('try:output')
    expect(notify).not.toHaveBeenCalled()
  })

  it('opens Meadow with an agent and answers a message without a toast', async () => {
    const notify = vi.fn()
    setDemoNotifier(notify)
    const agents = (await call('AssistantAgents')) as unknown[]
    expect(agents).toHaveLength(1)
    await call('AssistantStart', 'demo')
    await call('AssistantAsk', 'How do I update everything?', '')
    vi.runAllTimers()
    const chat = (await call('AssistantChat')) as { state: string; events: { type: string }[] }
    expect(chat.state).toBe('ready')
    expect(chat.events.some((e) => e.type === 'message')).toBe(true)
    expect(notify).not.toHaveBeenCalled()
    await call('AssistantStop')
  })
})
