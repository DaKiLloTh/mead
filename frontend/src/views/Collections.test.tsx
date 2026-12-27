// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/preact'

// Knows one translation; anything else falls back to the default the caller passes.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { defaultValue?: string }) =>
      key === 'collections.items.webDev.name' ? 'Веб-разработка' : (opts?.defaultValue ?? key),
  }),
}))
const { api } = vi.hoisted(() => ({ api: { getCollections: vi.fn(), installCollection: vi.fn() } }))
vi.mock('../lib/api', () => ({ api }))
vi.mock('../context/JobsContext', () => ({ useJobs: () => ({ runAction: vi.fn() }) }))
vi.mock('../context/RefreshSignal', () => ({ bump: vi.fn() }))

import Collections from './Collections'

afterEach(cleanup)

it('shows the translated name and falls back to the Go text when there is none', async () => {
  api.getCollections.mockResolvedValue([
    { name: 'Web Dev', description: 'English words', packages: [] },
    { name: 'Brand New', description: 'Only in Go', packages: [] },
  ])
  render(<Collections />)
  expect(await screen.findByText('Веб-разработка')).toBeTruthy()
  expect(screen.getByText('Brand New')).toBeTruthy()
  expect(screen.getByText('Only in Go')).toBeTruthy()
})
