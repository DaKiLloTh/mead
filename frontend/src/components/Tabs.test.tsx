// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/preact'
import { useSignal } from '@preact/signals'
import Tabs, { TabPanel } from './Tabs'

afterEach(cleanup)

const items = [
  { id: 'a', label: 'Alpha' },
  { id: 'b', label: 'Beta' },
  { id: 'c', label: 'Gamma' },
]

function Harness({ start = 'a', onChange }: { start?: string; onChange?: (id: string) => void }) {
  const value = useSignal(start)
  return (
    <>
      <Tabs
        idBase="t"
        items={items}
        value={value.value}
        label="Letters"
        onChange={(id) => {
          value.value = id
          onChange?.(id)
        }}
      />
      <TabPanel idBase="t" value={value.value}>
        panel {value.value}
      </TabPanel>
    </>
  )
}

const tabs = (c: Element) => [...c.querySelectorAll<HTMLElement>('[role="tab"]')]

describe('Tabs', () => {
  it('renders a named tablist of buttons with selection, controls and a roving tabindex', () => {
    const { container } = render(<Harness start="b" />)
    expect(container.querySelector('[role="tablist"]')?.getAttribute('aria-label')).toBe('Letters')
    const t = tabs(container)
    expect(t.map((x) => x.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false'])
    expect(t.map((x) => x.tabIndex)).toEqual([-1, 0, -1])
    expect(t.every((x) => x.getAttribute('type') === 'button')).toBe(true)
    expect(t.every((x) => x.getAttribute('aria-controls') === 't-panel')).toBe(true)
    expect(t[1].className).toContain('tab-active')
  })

  it('labels the panel by the selected tab', () => {
    const { container } = render(<Harness start="b" />)
    const panel = container.querySelector('[role="tabpanel"]')!
    expect(panel.id).toBe('t-panel')
    expect(panel.getAttribute('aria-labelledby')).toBe('t-tab-b')
    expect(container.querySelector('#t-tab-b')?.textContent).toBe('Beta')
  })

  it('selects on click', async () => {
    const onChange = vi.fn()
    const { container } = render(<Harness onChange={onChange} />)
    fireEvent.click(tabs(container)[2])
    expect(onChange).toHaveBeenCalledWith('c')
    await vi.waitFor(() => expect(tabs(container)[2].getAttribute('aria-selected')).toBe('true'))
  })

  it.each([
    ['ArrowRight', 'a', 'b'],
    ['ArrowRight', 'c', 'a'],
    ['ArrowLeft', 'b', 'a'],
    ['ArrowLeft', 'a', 'c'],
    ['Home', 'c', 'a'],
    ['End', 'a', 'c'],
  ])('%s from %s moves to %s, selects it and focuses it', async (key, from, to) => {
    const onChange = vi.fn()
    const { container } = render(<Harness start={from} onChange={onChange} />)
    const list = container.querySelector('[role="tablist"]')!
    tabs(container)[items.findIndex((i) => i.id === from)].focus()
    fireEvent.keyDown(list, { key })
    expect(onChange).toHaveBeenCalledWith(to)
    expect(document.activeElement?.id).toBe(`t-tab-${to}`)
  })

  it('moves from the focused tab when focus is not on the selected one', () => {
    const onChange = vi.fn()
    const { container } = render(<Harness start="a" onChange={onChange} />)
    tabs(container)[1].focus()
    fireEvent.keyDown(container.querySelector('[role="tablist"]')!, { key: 'ArrowRight' })
    expect(onChange).toHaveBeenCalledWith('c')
  })

  it('ignores other keys', () => {
    const onChange = vi.fn()
    const { container } = render(<Harness onChange={onChange} />)
    fireEvent.keyDown(container.querySelector('[role="tablist"]')!, { key: 'a' })
    expect(onChange).not.toHaveBeenCalled()
  })

  it('points aria-controls at another panel when given a panelId', () => {
    const { container } = render(<Tabs idBase="k" panelId="other" items={items} value="a" onChange={() => {}} />)
    expect(tabs(container)[0].getAttribute('aria-controls')).toBe('other')
  })
})
