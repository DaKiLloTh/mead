// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, opts?: { code?: number }) => (opts ? `${key}:${opts.code}` : key) }),
  Trans: () => null,
}))
const { api, confirm } = vi.hoisted(() => ({
  api: {
    services: vi.fn(),
    serviceStart: vi.fn(),
    serviceRun: vi.fn(),
    serviceStop: vi.fn(),
    serviceRestart: vi.fn(),
    servicesCleanup: vi.fn(),
    serviceLog: vi.fn(),
    revealServiceLog: vi.fn(),
    serviceKill: vi.fn(),
    revealServiceFile: vi.fn(),
  },
  confirm: vi.fn(),
}))
vi.mock('../lib/api', () => ({ api }))
vi.mock('../context/ConfirmContext', () => ({ useConfirm: () => confirm }))
vi.mock('../context/CapabilitiesSignal', () => ({ useCapabilities: () => ({ hasFinder: true }) }))
vi.mock('../context/JobsContext', () => ({
  useJobs: () => ({ runAction: async (action: () => Promise<string>) => void (await action()) }),
}))
vi.mock('../context/RefreshSignal', async () => {
  const { signal } = await import('@preact/signals')
  return { bump: vi.fn(), refreshSignal: signal(0) }
})

import { loadServices } from '../context/ServicesSignal'
import Services from './Services'
import { attachedSignal, chatDraftSignal, chatEnabledSignal, resetChatForTests } from '../context/AssistantChatSignal'

const redis = { name: 'redis', status: 'started', running: true, pid: 42, registered: true, logPath: '/log/redis' }
const nginx = { name: 'nginx', status: 'none', running: false, pid: 0, registered: false }
const pg = {
  name: 'postgres',
  status: 'error',
  running: false,
  pid: 0,
  exitCode: 1,
  registered: true,
  command: 'postgres -D /data',
  workingDir: '/data',
  logPath: '/log/pg',
  errorLogPath: '/log/pg-errors',
}

async function show(...services: object[]) {
  api.services.mockResolvedValue(services)
  loadServices()
  render(<Services />)
  await screen.findByText((services[0] as { name: string }).name)
}

beforeEach(() => {
  cleanup()
  vi.resetAllMocks()
  api.serviceLog.mockResolvedValue({ text: 'ready', truncated: false })
  api.revealServiceLog.mockResolvedValue(undefined)
  api.revealServiceFile.mockResolvedValue(undefined)
  confirm.mockResolvedValue({ ok: true, checked: [] })
})

it('opens and closes the details', async () => {
  await show(pg)
  fireEvent.click(screen.getByText('postgres'))
  const command = await screen.findByText('postgres -D /data')
  expect(command.closest('td')?.className).toContain('bg-surface-hi')
  for (const text of ['/data', '/log/pg', '/log/pg-errors', 'services.yes']) screen.getByText(text)
  fireEvent.click(screen.getByText('postgres'))
  await waitFor(() => expect(screen.queryByText('postgres -D /data')).toBeNull())
})

it('opens the error log from the exit code, and switches to the other log', async () => {
  await show(redis, pg)
  expect(screen.getAllByText(/services.exited/)).toHaveLength(1)
  fireEvent.click(screen.getByText('services.exited:1'))
  await screen.findByText('ready')
  expect(api.serviceLog).toHaveBeenLastCalledWith('postgres', true)
  fireEvent.click(screen.getByRole('button', { name: 'services.log' }))
  await waitFor(() => expect(api.serviceLog).toHaveBeenLastCalledWith('postgres', false))
})

it('refreshes a log and shows its file', async () => {
  await show(redis)
  fireEvent.click(screen.getByText('redis'))
  const details = (await screen.findByText('ready')).closest('td')!
  expect(screen.queryByText('services.runOnce')).toBeNull()
  api.serviceLog.mockResolvedValue({ text: 'newer', truncated: true })
  fireEvent.click(within(details).getByText('common.refresh'))
  await screen.findByText('newer')
  screen.getByText('services.logTail')
  fireEvent.click(screen.getByText('packageDetail.revealInFinder'))
  expect(api.revealServiceLog).toHaveBeenCalledWith('redis', false)
})

it('says when nothing has been logged', async () => {
  api.serviceLog.mockResolvedValue({ text: '', truncated: false })
  await show(redis)
  fireEvent.click(screen.getByText('redis'))
  await screen.findByText('services.logEmpty')
})

it('says when a service has no log, without reading one', async () => {
  await show(nginx)
  fireEvent.click(screen.getByText('nginx'))
  await screen.findByText('services.noLog')
  expect(screen.queryByText('packageDetail.revealInFinder')).toBeNull()
  expect(api.serviceLog).not.toHaveBeenCalled()
})

it('reads the systemd journal, which has no file to show', async () => {
  await show({ ...nginx, journalUnit: 'homebrew.nginx' })
  fireEvent.click(screen.getByText('nginx'))
  await screen.findByText('ready')
  expect(screen.queryByText('packageDetail.revealInFinder')).toBeNull()
})

it('shows why a log could not be read', async () => {
  api.serviceLog.mockRejectedValue('permission denied')
  await show(redis)
  fireEvent.click(screen.getByText('redis'))
  await screen.findByText('permission denied')
})

it('asks how to start a stopped service', async () => {
  await show(nginx)
  fireEvent.click(screen.getByTitle('services.startTooltip'))
  fireEvent.click(await screen.findByText('services.runOnce'))
  await waitFor(() => expect(api.serviceRun).toHaveBeenCalledWith('nginx'))
  expect(api.serviceStart).not.toHaveBeenCalled()
  const start = screen.getByText<HTMLButtonElement>('services.startAtLogin')
  await waitFor(() => expect(start.disabled).toBe(false))
  fireEvent.click(start)
  await waitFor(() => expect(api.serviceStart).toHaveBeenCalledWith('nginx'))
})

it('stops, restarts and cleans up', async () => {
  await show(redis)
  fireEvent.click(screen.getByTitle('services.stopTooltip'))
  await waitFor(() => expect(api.serviceStop).toHaveBeenCalledWith('redis'))
  const restart = screen.getByTitle<HTMLButtonElement>('services.restartTooltip')
  await waitFor(() => expect(restart.disabled).toBe(false))
  fireEvent.click(restart)
  await waitFor(() => expect(api.serviceRestart).toHaveBeenCalledWith('redis'))
  fireEvent.click(screen.getByText(/services.cleanUpUnused/))
  await waitFor(() => expect(api.servicesCleanup).toHaveBeenCalledOnce())
})

it('force stops a running service only after confirming', async () => {
  await show(redis)
  fireEvent.click(screen.getByText('redis'))
  fireEvent.click(await screen.findByText('services.kill'))
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1))
  expect(confirm.mock.calls[0][0]).toMatchObject({ danger: true, title: 'services.killConfirmTitle:undefined' })
  await waitFor(() => expect(api.serviceKill).toHaveBeenCalledWith('redis'))
})

it('does not kill when the confirm is cancelled', async () => {
  confirm.mockResolvedValue({ ok: false, checked: [] })
  await show(redis)
  fireEvent.click(screen.getByText('redis'))
  fireEvent.click(await screen.findByText('services.kill'))
  await waitFor(() => expect(confirm).toHaveBeenCalled())
  expect(api.serviceKill).not.toHaveBeenCalled()
})

it('offers no force stop for a stopped service', async () => {
  await show(nginx)
  fireEvent.click(screen.getByText('nginx'))
  await screen.findByText('services.noLog')
  expect(screen.queryByText('services.kill')).toBeNull()
})

it('shows the service file and reveals it', async () => {
  await show({ ...nginx, file: '/opt/homebrew/opt/nginx/sh.brew.nginx.plist' })
  fireEvent.click(screen.getByText('nginx'))
  await screen.findByText('/opt/homebrew/opt/nginx/sh.brew.nginx.plist')
  const dl = screen.getByText('services.serviceFile').closest('dl')!
  fireEvent.click(within(dl).getByText('packageDetail.revealInFinder'))
  expect(api.revealServiceFile).toHaveBeenCalledWith('nginx')
})

it('shows the bee error alert with Try again, and no table, when services fail to load', async () => {
  api.services.mockRejectedValue(new Error('brew services failed'))
  loadServices()
  render(<Services />)
  expect(await screen.findByText(/brew services failed/)).toBeTruthy()
  expect(screen.getByText('services.errorTitle')).toBeTruthy()
  expect(screen.queryByRole('table')).toBeNull()
  api.services.mockResolvedValue([redis])
  fireEvent.click(screen.getByText('common.tryAgain'))
  expect(await screen.findByText('redis')).toBeTruthy()
})

it('keeps the name column and hides User and PID below a container width', async () => {
  await show(redis)
  const cols = document.querySelectorAll('col')
  expect(cols[2].className).toContain('hidden')
  expect(cols[3].className).toContain('hidden')
  expect(cols[1].className).not.toContain('hidden')
})

it('offers Ask Meadow only on a service that failed, and only while Meadow is on', async () => {
  resetChatForTests()
  await show(redis, pg)
  expect(screen.queryByRole('button', { name: /assistant.askAbout/ })).toBeNull()
  cleanup()
  chatEnabledSignal.value = true
  await show(redis, pg)
  const buttons = screen.getAllByRole('button', { name: /assistant.askAbout/ })
  expect(buttons).toHaveLength(1)
  fireEvent.click(buttons[0])
  expect(chatDraftSignal.value).toBe('assistant.askService:undefined')
  expect(attachedSignal.value?.detail).toBe('service postgres: status error, last exit code 1')
  resetChatForTests()
})
