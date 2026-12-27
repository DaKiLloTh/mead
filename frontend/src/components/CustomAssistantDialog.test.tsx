// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: Record<string, string>) => (o ? `${key}|${Object.values(o).join('|')}` : key),
  }),
}))
const m = vi.hoisted(() => ({
  api: { checkAssistant: vi.fn(), saveAssistant: vi.fn(), pickAssistantProgram: vi.fn() },
}))
vi.mock('../lib/api', () => ({ api: m.api }))

import CustomAssistantDialog from './CustomAssistantDialog'

const onClose = vi.fn()
const onSaved = vi.fn()
const add = () => render(<CustomAssistantDialog agent={null} onClose={onClose} onSaved={onSaved} />)
const type = (label: string, value: string) => fireEvent.input(screen.getByLabelText(label), { target: { value } })
const fill = () => {
  type('settings.chatFormName', ' My agent ')
  type('settings.chatFormCommand', '/opt/bin/my-agent')
  type('settings.chatFormArgs', '--acp')
}
const ok = { ok: true, reason: '', name: 'Fake Agent', detail: '' }
const fail = (reason: string, detail = '') => ({ ok: false, reason, name: '', detail })

beforeEach(() => {
  cleanup()
  vi.resetAllMocks()
})

describe('adding', () => {
  it('saves what was typed, tells the parent and closes on a clean check', async () => {
    m.api.saveAssistant.mockResolvedValue({ saved: true, id: 'custom-my-agent', check: ok })
    add()
    fill()
    fireEvent.click(screen.getByText('settings.chatFormSave'))
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith('custom-my-agent', 'My agent'))
    expect(m.api.saveAssistant).toHaveBeenCalledWith(
      { id: '', name: 'My agent', command: '/opt/bin/my-agent', args: ['--acp'], env: {} },
      false
    )
    expect(onClose).toHaveBeenCalled()
  })

  it('asks for a name and a program, and for a well-formed environment', async () => {
    add()
    fireEvent.click(screen.getByText('settings.chatFormSave'))
    expect((await screen.findByRole('alert')).textContent).toBe('settings.chatFormNeeded')
    fill()
    type('settings.chatFormEnv', 'good=1\noops')
    fireEvent.click(screen.getByText('settings.chatFormSave'))
    expect((await screen.findByRole('alert')).textContent).toBe('settings.chatFormEnvBad|2')
    expect(m.api.saveAssistant).not.toHaveBeenCalled()
  })

  it('checks without saving and shows that it works', async () => {
    m.api.checkAssistant.mockResolvedValue(ok)
    add()
    fill()
    fireEvent.click(screen.getByText('settings.chatFormCheck'))
    const note = await screen.findByTestId('check-result')
    expect(note.textContent).toContain('settings.chatCheckOk|Fake Agent')
    expect(m.api.saveAssistant).not.toHaveBeenCalled()
    expect(screen.queryByText('settings.chatFormSaveAnyway')).toBeNull()
  })

  it.each([
    ['notfound', 'settings.chatCheckNotfound'],
    ['notexecutable', 'settings.chatCheckNotexecutable'],
    ['notacp', 'settings.chatCheckNotacp'],
    ['timeout', 'settings.chatCheckTimeout'],
    ['something-new', 'settings.chatCheckFailed'],
  ])('says in plain words why a %s check failed, and saves nothing', async (reason, key) => {
    m.api.saveAssistant.mockResolvedValue({ saved: false, id: '', check: fail(reason, 'it printed usage') })
    add()
    fill()
    fireEvent.click(screen.getByText('settings.chatFormSave'))
    const note = await screen.findByTestId('check-result')
    expect(note.textContent).toContain(`${key}|`)
    expect(note.textContent).toContain('/opt/bin/my-agent')
    expect(note.textContent).toContain('settings.chatCheckDetail|it printed usage')
    expect(onSaved).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('can keep a program that failed the check, when asked to', async () => {
    m.api.saveAssistant
      .mockResolvedValueOnce({ saved: false, id: '', check: fail('notfound') })
      .mockResolvedValueOnce({ saved: true, id: 'custom-my-agent', check: fail('notfound') })
    add()
    fill()
    fireEvent.click(screen.getByText('settings.chatFormSave'))
    fireEvent.click(await screen.findByText('settings.chatFormSaveAnyway'))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(m.api.saveAssistant).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'My agent' }), true)
    expect(onClose).toHaveBeenCalled()
  })

  it('stays open to say a sign-in is needed, then closes', async () => {
    m.api.saveAssistant.mockResolvedValue({ saved: true, id: 'custom-x', check: { ...ok, reason: 'signin' } })
    add()
    fill()
    fireEvent.click(screen.getByText('settings.chatFormSave'))
    const note = await screen.findByTestId('check-result')
    expect(note.textContent).toContain('settings.chatCheckSignin|Fake Agent')
    expect(onSaved).toHaveBeenCalledWith('custom-x', 'My agent')
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('common.close'))
    expect(onClose).toHaveBeenCalled()
  })

  it('shows what is happening while the program starts, and blocks a second click', async () => {
    let done: (v: unknown) => void = () => {}
    m.api.checkAssistant.mockReturnValue(new Promise((r) => (done = r)))
    add()
    fill()
    fireEvent.click(screen.getByText('settings.chatFormCheck'))
    expect((await screen.findByText(/settings.chatFormChecking/)).textContent).toContain('My agent')
    expect((screen.getByText('settings.chatFormSave') as HTMLButtonElement).disabled).toBe(true)
    done(ok)
    await screen.findByTestId('check-result')
    expect(screen.queryByText(/settings.chatFormChecking/)).toBeNull()
  })

  it('shows an error from the backend', async () => {
    m.api.saveAssistant.mockRejectedValue('the name is too long')
    add()
    fill()
    fireEvent.click(screen.getByText('settings.chatFormSave'))
    expect((await screen.findByRole('alert')).textContent).toBe('the name is too long')
  })

  it('cancels', () => {
    add()
    fireEvent.click(screen.getByText('common.cancel'))
    expect(onClose).toHaveBeenCalled()
  })
})

describe('the file chooser', () => {
  it('fills in the program, and names the assistant after it when no name was typed', async () => {
    m.api.pickAssistantProgram.mockResolvedValue('/Users/me/bin/zed-agent')
    add()
    fireEvent.click(screen.getByText('settings.chatFormChoose'))
    await waitFor(() =>
      expect((screen.getByLabelText('settings.chatFormCommand') as HTMLInputElement).value).toBe(
        '/Users/me/bin/zed-agent'
      )
    )
    expect((screen.getByLabelText('settings.chatFormName') as HTMLInputElement).value).toBe('zed-agent')
  })

  it('keeps a name that was typed, and does nothing when cancelled', async () => {
    m.api.pickAssistantProgram.mockResolvedValueOnce('/x/y').mockResolvedValueOnce('')
    add()
    type('settings.chatFormName', 'Mine')
    fireEvent.click(screen.getByText('settings.chatFormChoose'))
    await waitFor(() =>
      expect((screen.getByLabelText('settings.chatFormCommand') as HTMLInputElement).value).toBe('/x/y')
    )
    expect((screen.getByLabelText('settings.chatFormName') as HTMLInputElement).value).toBe('Mine')
    fireEvent.click(screen.getByText('settings.chatFormChoose'))
    await new Promise((r) => setTimeout(r))
    expect((screen.getByLabelText('settings.chatFormCommand') as HTMLInputElement).value).toBe('/x/y')
  })

  it('shows why the chooser failed', async () => {
    m.api.pickAssistantProgram.mockRejectedValue('no dialog here')
    add()
    fireEvent.click(screen.getByText('settings.chatFormChoose'))
    expect((await screen.findByRole('alert')).textContent).toBe('no dialog here')
  })
})

describe('editing', () => {
  const agent = { id: 'custom-mine', name: 'Mine', command: '/bin/mine', args: ['--acp', 'two words'], env: { A: '1' } }

  it('starts with what is stored and keeps the ID', async () => {
    m.api.saveAssistant.mockResolvedValue({ saved: true, id: 'custom-mine', check: ok })
    render(<CustomAssistantDialog agent={agent} onClose={onClose} onSaved={onSaved} />)
    expect((screen.getByLabelText('settings.chatFormName') as HTMLInputElement).value).toBe('Mine')
    expect((screen.getByLabelText('settings.chatFormArgs') as HTMLInputElement).value).toBe('--acp "two words"')
    expect((screen.getByLabelText('settings.chatFormEnv') as HTMLTextAreaElement).value).toBe('A=1')
    expect(screen.getByText('settings.chatFormEditTitle|Mine')).toBeTruthy()
    type('settings.chatFormName', 'Renamed')
    fireEvent.click(screen.getByText('settings.chatFormSave'))
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith('custom-mine', 'Renamed'))
    expect(m.api.saveAssistant).toHaveBeenCalledWith(
      { id: 'custom-mine', name: 'Renamed', command: '/bin/mine', args: ['--acp', 'two words'], env: { A: '1' } },
      false
    )
  })
})
