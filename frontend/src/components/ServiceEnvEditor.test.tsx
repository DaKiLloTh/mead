// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: { name?: string }) => (o?.name ? `${key}:${o.name}` : key) }),
  Trans: ({ i18nKey, values }: { i18nKey: string; values: { path: string } }) => `${i18nKey}:${values.path}`,
}))

const m = vi.hoisted(() => ({
  api: { serviceEnv: vi.fn(), setServiceEnv: vi.fn() },
  confirm: vi.fn(),
}))
vi.mock('../lib/api', () => ({ api: m.api }))
vi.mock('../context/ConfirmContext', () => ({ useConfirm: () => m.confirm }))

import ServiceEnvEditor from './ServiceEnvEditor'

const onRestart = vi.fn()
const env = (text = '', exists = text !== '') => ({ path: '~/.homebrew/services/redis.env', text, exists })

async function open(props: { running?: boolean; user?: string; text?: string } = {}) {
  m.api.serviceEnv.mockResolvedValue(env(props.text))
  render(
    <ServiceEnvEditor name="redis" running={props.running ?? true} user={props.user ?? 'sam'} onRestart={onRestart} />
  )
  fireEvent.click(screen.getByText('services.environment'))
}
const box = async () => (await screen.findByRole('textbox')) as HTMLTextAreaElement
const save = () => screen.getByText('common.save') as HTMLButtonElement

beforeEach(() => {
  vi.resetAllMocks()
  m.api.setServiceEnv.mockResolvedValue(undefined)
  m.confirm.mockResolvedValue({ ok: true, checked: [] })
})
afterEach(cleanup)

describe('ServiceEnvEditor', () => {
  it('loads only when opened, and shows the file and its path', async () => {
    m.api.serviceEnv.mockResolvedValue(env('PORT=1\n'))
    render(<ServiceEnvEditor name="redis" running user="sam" onRestart={onRestart} />)
    expect(m.api.serviceEnv).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('services.environment'))
    expect((await box()).value).toBe('PORT=1\n')
    expect(screen.getByText('services.envDescription:~/.homebrew/services/redis.env')).toBeTruthy()
    expect(save().disabled).toBe(true)
  })

  it('saves, then offers a restart on a running service', async () => {
    await open()
    fireEvent.input(await box(), { target: { value: 'PORT=6380\n' } })
    expect(save().disabled).toBe(false)
    m.api.serviceEnv.mockResolvedValue(env('PORT=6380\n'))
    fireEvent.click(save())
    await waitFor(() => expect(m.api.setServiceEnv).toHaveBeenCalledWith('redis', 'PORT=6380\n'))
    await waitFor(() => expect(onRestart).toHaveBeenCalledTimes(1))
    expect(m.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'services.envRestartTitle:redis' }))
    expect(screen.getByText('services.envSavedRunning')).toBeTruthy()
  })

  it('does not restart when the user says no', async () => {
    m.confirm.mockResolvedValue({ ok: false, checked: [] })
    await open()
    fireEvent.input(await box(), { target: { value: 'A=1' } })
    fireEvent.click(save())
    await waitFor(() => expect(m.confirm).toHaveBeenCalled())
    expect(onRestart).not.toHaveBeenCalled()
  })

  it('does not ask about a restart for a stopped service', async () => {
    await open({ running: false })
    fireEvent.input(await box(), { target: { value: 'A=1' } })
    fireEvent.click(save())
    await waitFor(() => expect(screen.getByText('services.envSaved')).toBeTruthy())
    expect(m.confirm).not.toHaveBeenCalled()
  })

  it('shows the error for a bad line and keeps the text', async () => {
    m.api.setServiceEnv.mockRejectedValue('line 1: "oops" needs a KEY=value')
    await open()
    fireEvent.input(await box(), { target: { value: 'oops' } })
    fireEvent.click(save())
    expect(await screen.findByText(/needs a KEY=value/)).toBeTruthy()
    expect((await box()).value).toBe('oops')
    expect(m.confirm).not.toHaveBeenCalled()
  })

  it('shows a load error', async () => {
    m.api.serviceEnv.mockRejectedValue('permission denied')
    render(<ServiceEnvEditor name="redis" running user="sam" onRestart={onRestart} />)
    fireEvent.click(screen.getByText('services.environment'))
    expect(await screen.findByText(/permission denied/)).toBeTruthy()
  })

  it('cancels edits', async () => {
    await open({ text: 'A=1\n' })
    fireEvent.input(await box(), { target: { value: 'A=2\n' } })
    fireEvent.click(screen.getByText('common.cancel'))
    expect((await box()).value).toBe('A=1\n')
  })

  it('does not offer editing for a root service', async () => {
    await open({ user: 'root' })
    expect(await screen.findByText('services.envRoot')).toBeTruthy()
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('closes again', async () => {
    await open()
    await box()
    fireEvent.click(screen.getByText('services.environment'))
    expect(screen.queryByRole('textbox')).toBeNull()
  })
})
