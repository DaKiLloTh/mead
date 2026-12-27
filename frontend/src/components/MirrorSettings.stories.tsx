import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, waitFor } from 'storybook/test'
import MirrorSettings from './MirrorSettings'
import { fails } from '../../.storybook/mocks/wailsApi'

const meta: Meta<typeof MirrorSettings> = {
  title: 'Components/MirrorSettings',
  component: MirrorSettings,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof MirrorSettings>

const names = ['HOMEBREW_BOTTLE_DOMAIN', 'HOMEBREW_API_DOMAIN', 'HOMEBREW_BREW_GIT_REMOTE', 'https_proxy', 'all_proxy']
const withValues =
  (values: Record<string, string>, lockedBy = '') =>
  () => ({
    path: '~/.homebrew/brew.env',
    settings: names.map((name) => ({
      name,
      value: values[name] ?? '',
      enabled: false,
      inUserFile: name in values,
      lockedBy: name in values ? lockedBy : '',
    })),
  })

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByLabelText('Bottle downloads')).toHaveValue('')
    await expect(canvas.getByText(/trusted to serve the software/)).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Save' })).toBeDisabled()
  },
}

export const PresetFillsFields: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.selectOptions(await canvas.findByLabelText('Mirror'), 'USTC')
    await expect(canvas.getByLabelText('Bottle downloads')).toHaveValue('https://mirrors.ustc.edu.cn/homebrew-bottles')
    await expect(canvas.getByRole('button', { name: 'Save' })).toBeEnabled()
  },
}

export const RefusesHttp: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(await canvas.findByLabelText('Bottle downloads'), 'http://mirror.example')
    await expect(canvas.getByText(/Enter an https:\/\/ address/)).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Save' })).toBeDisabled()
  },
}

export const BadProxy: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(await canvas.findByLabelText('HTTPS proxy'), '127.0.0.1:7890')
    await expect(canvas.getByText(/Enter an http/)).toBeVisible()
  },
}

export const SavedMirrorShowsAsPreset: Story = {
  parameters: {
    backend: {
      'app.App.BrewSettings': withValues({
        HOMEBREW_BOTTLE_DOMAIN: 'https://mirrors.tuna.tsinghua.edu.cn/homebrew-bottles',
        HOMEBREW_API_DOMAIN: 'https://mirrors.tuna.tsinghua.edu.cn/homebrew-bottles/api',
        HOMEBREW_BREW_GIT_REMOTE: 'https://mirrors.tuna.tsinghua.edu.cn/git/homebrew/brew.git',
      }),
    },
  },
  play: async ({ canvas }) => {
    await waitFor(() => expect(canvas.getByLabelText('Mirror')).toHaveValue('tuna'))
  },
}

/** A long address wraps inside its box instead of widening the card. */
export const LongAddress: Story = {
  parameters: {
    backend: {
      'app.App.BrewSettings': withValues({
        HOMEBREW_BOTTLE_DOMAIN: `https://mirror.example/${'a-very-long-path-segment/'.repeat(8)}bottles`,
      }),
    },
  },
  play: async ({ canvas }) => {
    const input = await canvas.findByLabelText('Bottle downloads')
    await expect(input.scrollWidth).toBeGreaterThanOrEqual(input.clientWidth)
  },
}

export const LockedBySystemFile: Story = {
  parameters: {
    backend: {
      'app.App.BrewSettings': withValues(
        { HOMEBREW_BOTTLE_DOMAIN: 'https://corp.example/bottles' },
        '/etc/homebrew/brew.env'
      ),
    },
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByLabelText('Bottle downloads')).toBeDisabled()
    await expect(canvas.getByText(/\/etc\/homebrew\/brew\.env/)).toBeVisible()
  },
}

export const FailsToSave: Story = {
  parameters: { backend: { 'app.App.SetBrewSetting': fails('not allowed') } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(await canvas.findByLabelText('HTTPS proxy'), 'http://127.0.0.1:7890')
    await userEvent.click(canvas.getByRole('button', { name: 'Save' }))
    await expect(await canvas.findByText(/not allowed/)).toBeVisible()
    // What was typed stays so it can be fixed and saved again.
    await expect(canvas.getByLabelText('HTTPS proxy')).toHaveValue('http://127.0.0.1:7890')
    await expect(canvas.getByRole('button', { name: 'Save' })).toBeEnabled()
  },
}
