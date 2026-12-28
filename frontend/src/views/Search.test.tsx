// @vitest-environment happy-dom
//
// Component-rendering test using @testing-library/preact, exercising the
// actual async/timing behavior of Search's debounce + out-of-order-response
// guard -- not just the pure logic, but the real effect/render cycle.
//
// The scenario this proves (confirmed against the exact case discussed):
// three searches are issued in order 1, 2, 3, but their responses arrive
// out of order -- 1, then 3, then 2. Response 2 must be dropped (it's
// older than the already-applied response 3), leaving response 3's
// results on screen.

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/preact'
import type { SearchResult } from '../lib/api'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts && 'count' in opts ? `${key}:${opts.count}` : key),
  }),
}))

vi.mock('../context/JobsContext', () => ({
  useJobs: () => ({ runAction: vi.fn(), notify: vi.fn() }),
}))

vi.mock('../components/TryToolDialog', () => ({
  default: (p: { name: string; installed: boolean; onClose: () => void }) => (
    <div data-testid="try-dialog" data-installed={String(p.installed)}>
      {p.name}
      <button type="button" onClick={p.onClose}>
        close-try
      </button>
    </div>
  ),
}))

vi.mock('../context/ConfirmContext', () => ({
  useConfirm: () => vi.fn(async () => ({ ok: false, checked: [] })),
}))

vi.mock('../context/UserDataContext', () => ({
  useUserData: () => ({
    data: null,
    refresh: vi.fn(),
    isFavorite: () => false,
    toggleFavorite: vi.fn(),
    tagsFor: () => [],
    setTags: vi.fn(),
    noteFor: () => '',
    setNote: vi.fn(),
    snoozedUntil: () => null,
    snooze: vi.fn(),
    unsnooze: vi.fn(),
    allTags: [],
  }),
}))

const searchMock = vi.fn()
const popularityMock = vi.fn()
const listInstalledMock = vi.fn()
const providersMock = vi.fn(async (_command: string): Promise<SearchResult[]> => [])

vi.mock('../context/RefreshSignal', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../context/RefreshSignal')>()),
  bump: vi.fn(),
}))
vi.mock('../lib/api', () => ({
  api: {
    search: (...args: unknown[]) => searchMock(...args),
    providers: (command: string) => providersMock(command),
    listInstalled: (...args: unknown[]) => listInstalledMock(...args),
    searchPopularity: () => popularityMock(),
  },
}))

/** A promise plus its own resolve function, so a test can control exactly when and in what order each search "arrives". */
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

function result(name: string): SearchResult {
  return {
    name,
    isCask: false,
    desc: '',
    homepage: '',
    version: '',
    tap: 'homebrew/core',
    deprecated: false,
    disabled: false,
    autoUpdates: false,
  } as SearchResult
}

async function typeQuery(input: HTMLElement, value: string) {
  await act(async () => {
    fireEvent.input(input, { target: { value } })
  })
}

describe('Search: out-of-order response guard', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    searchMock.mockReset()
    listInstalledMock.mockReset()
    listInstalledMock.mockResolvedValue([])
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('drops a stale response that arrives after a newer one was already applied (issued 1,2,3 -- arrives 1,3,2)', async () => {
    const Search = (await import('./Search')).default

    const d1 = deferred<SearchResult[]>()
    const d2 = deferred<SearchResult[]>()
    const d3 = deferred<SearchResult[]>()
    searchMock.mockReturnValueOnce(d1.promise).mockReturnValueOnce(d2.promise).mockReturnValueOnce(d3.promise)

    render(<Search />)
    const input = screen.getByPlaceholderText('search.placeholder') as HTMLInputElement

    // Issue query 1, let its debounce elapse so the request actually fires.
    await typeQuery(input, '1')
    await act(async () => {
      vi.advanceTimersByTime(300)
    })
    expect(searchMock).toHaveBeenCalledTimes(1)

    // Issue query 2 before query 1's response has arrived.
    await typeQuery(input, '2')
    await act(async () => {
      vi.advanceTimersByTime(300)
    })
    expect(searchMock).toHaveBeenCalledTimes(2)

    // Issue query 3 before query 2's response has arrived either.
    await typeQuery(input, '3')
    await act(async () => {
      vi.advanceTimersByTime(300)
    })
    expect(searchMock).toHaveBeenCalledTimes(3)

    // Resolve out of issue order: 1, then 3, then 2.
    await act(async () => {
      d1.resolve([result('result-for-1')])
    })
    expect(screen.getByText('result-for-1')).toBeTruthy()

    await act(async () => {
      d3.resolve([result('result-for-3')])
    })
    expect(screen.getByText('result-for-3')).toBeTruthy()
    expect(screen.queryByText('result-for-1')).toBeNull()

    // Response 2 arrives last, after response 3 already applied -- it must
    // be dropped, leaving response 3's result on screen.
    await act(async () => {
      d2.resolve([result('result-for-2')])
    })
    expect(screen.queryByText('result-for-2')).toBeNull()
    expect(screen.getByText('result-for-3')).toBeTruthy()
  })

  it('applies each response as it arrives when nothing newer has resolved yet (progressive, not hard-cancelled)', async () => {
    const Search = (await import('./Search')).default

    const d1 = deferred<SearchResult[]>()
    searchMock.mockReturnValueOnce(d1.promise)

    render(<Search />)
    const input = screen.getByPlaceholderText('search.placeholder') as HTMLInputElement

    await typeQuery(input, 'arduino')
    await act(async () => {
      vi.advanceTimersByTime(300)
    })
    expect(searchMock).toHaveBeenCalledTimes(1)

    // The single in-flight request's own response renders as soon as it
    // resolves -- nothing about issuing it should have blocked that.
    await act(async () => {
      d1.resolve([result('arduino-cli'), result('arduino-ide')])
    })
    expect(screen.getByText('arduino-cli')).toBeTruthy()
    expect(screen.getByText('arduino-ide')).toBeTruthy()
  })
})

it('starts with the search typed on the Dashboard', async () => {
  const Search = (await import('./Search')).default
  const view = render(<Search initialQuery="wget" />)
  expect((view.container.querySelector('input[type=text]') as HTMLInputElement).value).toBe('wget')
})

describe('Search: packages that provide a command', () => {
  beforeEach(() => {
    cleanup()
    vi.useFakeTimers()
    searchMock.mockReset().mockResolvedValue([result('converter')])
    listInstalledMock.mockReset().mockResolvedValue([])
    providersMock.mockReset().mockResolvedValue([])
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  async function searchFor(q: string) {
    const Search = (await import('./Search')).default
    render(<Search />)
    await typeQuery(screen.getByPlaceholderText('search.placeholder'), q)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300)
    })
  }

  it('lists them above the normal results', async () => {
    providersMock.mockResolvedValue([result('imagemagick')])
    await searchFor(' convert ')
    expect(providersMock).toHaveBeenCalledWith('convert')
    const heading = screen.getByText('search.providesCommand')
    const provider = screen.getByText('imagemagick')
    const normal = screen.getByText('converter')
    expect(heading.compareDocumentPosition(provider) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(provider.compareDocumentPosition(normal) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(screen.getByText(/^search.tabCasks/))
    expect(screen.queryByText('imagemagick')).toBeNull()
  })

  it('marks the ones already installed', async () => {
    listInstalledMock.mockResolvedValue([{ name: 'imagemagick', isCask: false }])
    providersMock.mockResolvedValue([result('imagemagick')])
    await searchFor('convert')
    expect(screen.getByText('common.badgeInstalled')).toBeTruthy()
  })

  it('shows the normal results while the lookup is still running', async () => {
    providersMock.mockReturnValue(new Promise(() => {}))
    await searchFor('convert')
    expect(screen.getByText('converter')).toBeTruthy()
    expect(screen.queryByText('search.providesCommand')).toBeNull()
  })

  it('leaves the normal results alone when the lookup fails', async () => {
    providersMock.mockRejectedValue(new Error('nope'))
    await searchFor('convert')
    expect(screen.getByText('converter')).toBeTruthy()
    expect(screen.queryByText('search.providesCommand')).toBeNull()
  })

  it('drops an answer for something no longer being searched', async () => {
    const slow = deferred<SearchResult[]>()
    providersMock.mockReturnValueOnce(slow.promise)
    await searchFor('convert')
    await typeQuery(screen.getByPlaceholderText('search.placeholder'), 'wget')
    await act(async () => slow.resolve([result('imagemagick')]))
    expect(screen.queryByText('imagemagick')).toBeNull()
  })
})

describe('Search: sort by most installed', () => {
  beforeEach(() => {
    cleanup()
    vi.useFakeTimers()
    searchMock.mockReset().mockResolvedValue([result('alpha'), result('beta'), result('gamma')])
    listInstalledMock.mockReset().mockResolvedValue([])
    providersMock.mockReset().mockResolvedValue([])
    popularityMock.mockReset().mockResolvedValue({ 'formula:gamma': 900, 'formula:beta': 20 })
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  async function searchAndSort(value: string) {
    const Search = (await import('./Search')).default
    render(<Search />)
    await typeQuery(screen.getByPlaceholderText('search.placeholder'), 'a')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300)
    })
    await act(async () => {
      fireEvent.change(screen.getByRole('combobox'), { target: { value } })
    })
  }
  const order = () => screen.getAllByText(/^(alpha|beta|gamma)$/).map((e) => e.textContent)

  it('orders results by installs and goes back to best match', async () => {
    await searchAndSort('popularity')
    expect(order()).toEqual(['gamma', 'beta', 'alpha'])
    await act(async () => {
      fireEvent.change(screen.getByRole('combobox'), { target: { value: 'relevance' } })
    })
    expect(order()).toEqual(['alpha', 'beta', 'gamma'])
    expect(popularityMock).toHaveBeenCalledTimes(1)
  })

  it('asks again when sorting by installs a second time, and stops using old numbers if that fails', async () => {
    await searchAndSort('popularity')
    await act(async () => {
      fireEvent.change(screen.getByRole('combobox'), { target: { value: 'relevance' } })
    })
    popularityMock.mockRejectedValue('discover downloads are turned off')
    await act(async () => {
      fireEvent.change(screen.getByRole('combobox'), { target: { value: 'popularity' } })
    })
    expect(popularityMock).toHaveBeenCalledTimes(2)
    expect(order()).toEqual(['alpha', 'beta', 'gamma'])
    expect(screen.getByText(/search.sortPopularityFailed/)).toBeTruthy()
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('relevance')
  })

  it('keeps best match and says why when the numbers cannot be loaded', async () => {
    popularityMock.mockRejectedValue('offline')
    await searchAndSort('popularity')
    expect(order()).toEqual(['alpha', 'beta', 'gamma'])
    expect(screen.getByText(/search.sortPopularityFailed/)).toBeTruthy()
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('relevance')
  })
})

describe('Search: Try it', () => {
  beforeEach(() => {
    searchMock.mockReset()
    listInstalledMock.mockReset()
    listInstalledMock.mockResolvedValue([{ name: 'jq', isCask: false }])
  })
  afterEach(cleanup)

  it('opens the panel for a formula with whether it is installed, and not for a cask', async () => {
    const Search = (await import('./Search')).default
    searchMock.mockResolvedValue([result('jq'), result('rg'), { ...result('app'), isCask: true }])
    render(<Search initialQuery="x" />)
    const buttons = await screen.findAllByText('tryTool.tryIt')
    // The cask has no Try it.
    expect(buttons).toHaveLength(2)
    fireEvent.click(buttons[0])
    let dialog = await screen.findByTestId('try-dialog')
    expect(dialog.textContent).toContain('jq')
    expect(dialog.getAttribute('data-installed')).toBe('true')
    fireEvent.click(screen.getByText('close-try'))
    await waitFor(() => expect(screen.queryByTestId('try-dialog')).toBeNull())
    fireEvent.click((await screen.findAllByText('tryTool.tryIt'))[1])
    dialog = await screen.findByTestId('try-dialog')
    expect(dialog.textContent).toContain('rg')
    expect(dialog.getAttribute('data-installed')).toBe('false')
  })
})
