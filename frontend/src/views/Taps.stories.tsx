import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import Taps from './Taps'
import { fails, fakeTaps } from '../../.storybook/mocks/wailsApi'

/** Untrusted on the first load, trusted on every load after it. */
function tapsTrustedAfterFirstLoad() {
  let loads = 0
  const tap = fakeTaps[1]
  return () => [{ ...tap, trust: loads++ === 0 ? 'untrusted' : 'trusted' }]
}

const meta: Meta<typeof Taps> = {
  title: 'Views/Taps',
  component: Taps,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof Taps>

export const Default: Story = {
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByText('Not trusted')).toBeVisible()
    await userEvent.click(canvas.getByText('hashicorp/tap'))
    await expect(await canvas.findByText('34 formulae · 2 casks')).toBeVisible()
  },
}

export const AddFieldIsNamed: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('textbox', { name: /^user\/repo/ })).toBeVisible()
  },
}

export const TrustATap: Story = {
  parameters: { backend: { 'app.App.Taps': tapsTrustedAfterFirstLoad() } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Trust' }))
    await expect(await canvas.findByText('Trusted')).toBeVisible()
    await expect(canvas.queryByText('Not trusted')).toBeNull()
  },
}

export const OldHomebrew: Story = {
  parameters: { backend: { 'app.App.Taps': () => fakeTaps.map((tap) => ({ ...tap, trust: '' })) } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('hashicorp/tap')).toBeVisible()
    await expect(canvas.queryByRole('button', { name: 'Trust' })).toBeNull()
  },
}

export const Empty: Story = {
  parameters: { backend: { 'app.App.Taps': () => [] } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('No taps installed.')).toBeVisible()
  },
}

export const LoadError: Story = {
  parameters: { backend: { 'app.App.Taps': fails('brew tap-info failed') } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/brew tap-info failed/)).toBeVisible()
  },
}

export const FromAnAddress: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(await canvas.findByPlaceholderText(/user\/repo/), 'acme/tools')
    await userEvent.click(canvas.getByLabelText("It isn't on GitHub"))
    await userEvent.type(canvas.getByLabelText('Address'), 'http://me:secret@example.com/tools.git')
    await expect(canvas.getByText(/same network/)).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Add tap' }))
    await expect(await canvas.findByRole('alert')).toHaveTextContent(/password/)
  },
}
