// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/preact'
import { capabilitiesSignal } from '../context/CapabilitiesSignal'
import { defaultCapabilities } from '../context/capabilitiesCache'
import PageTitle from './PageTitle'

afterEach(cleanup)

function show(hasNativeToolbar: boolean) {
  capabilitiesSignal.value = { caps: { ...defaultCapabilities, hasNativeToolbar }, loading: false, error: null }
  render(<PageTitle className="mb-1">Installed</PageTitle>)
  return screen.getByRole('heading', { level: 1, name: 'Installed' })
}

it("is only for screen readers when the window's toolbar shows the title", () => {
  expect(show(true).className).toBe('sr-only')
})

it('is drawn on the page when there is no toolbar', () => {
  expect(show(false).className).toBe('text-[30px] leading-[33px] font-bold tracking-[-0.025em] mb-1')
})
