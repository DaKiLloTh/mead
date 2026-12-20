// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  Trans: ({ i18nKey }: { i18nKey: string }) => i18nKey,
}))

const m = vi.hoisted(() => ({
  jobWorks: true,
  api: { analyticsEnabled: vi.fn(), analyticsSetEnabled: vi.fn() },
}))
vi.mock('../context/JobsContext', () => ({
  useJobs: () => ({
    runAction: async (action: () => Promise<string>) => {
      await action()
      return { status: m.jobWorks ? 'success' : 'error' }
    },
  }),
}))
vi.mock('../lib/api', () => ({ api: m.api }))

import AnalyticsSetting from './AnalyticsSetting'

const toggle = () => screen.findByLabelText<HTMLInputElement>('settings.analyticsToggle')

beforeEach(() => {
  vi.resetAllMocks()
  m.jobWorks = true
})
afterEach(cleanup)

describe('AnalyticsSetting', () => {
  it('shows whether analytics are on and turns them off', async () => {
    m.api.analyticsEnabled.mockResolvedValueOnce(true).mockResolvedValue(false)
    render(<AnalyticsSetting />)
    const input = await toggle()
    expect(input.checked).toBe(true)
    fireEvent.click(input)
    await waitFor(() => expect(m.api.analyticsSetEnabled).toHaveBeenCalledWith(false))
    await waitFor(() => expect(input.disabled).toBe(false))
    expect(input.checked).toBe(false)
    expect(screen.queryByText('settings.analyticsBlocked')).toBeNull()
  })

  it('says why they stay off when the environment blocks them', async () => {
    m.api.analyticsEnabled.mockResolvedValue(false)
    render(<AnalyticsSetting />)
    fireEvent.click(await toggle())
    await screen.findByText('settings.analyticsBlocked')
    await waitFor(async () => expect((await toggle()).checked).toBe(false))
  })

  it('does not blame the environment when the command failed', async () => {
    m.jobWorks = false
    m.api.analyticsEnabled.mockResolvedValue(false)
    render(<AnalyticsSetting />)
    const input = await toggle()
    fireEvent.click(input)
    await waitFor(() => expect(m.api.analyticsEnabled).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(input.disabled).toBe(false))
    expect(screen.queryByText('settings.analyticsBlocked')).toBeNull()
  })

  it('shows an error when the state cannot be read', async () => {
    m.api.analyticsEnabled.mockRejectedValue('broken')
    render(<AnalyticsSetting />)
    await screen.findByText(/broken/)
    expect(screen.queryByLabelText('settings.analyticsToggle')).toBeNull()
  })
})
