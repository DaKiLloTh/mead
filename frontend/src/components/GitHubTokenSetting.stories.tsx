import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, waitFor } from 'storybook/test'
import GitHubTokenSetting from './GitHubTokenSetting'
import { fails } from '../../.storybook/mocks/wailsApi'

const meta: Meta<typeof GitHubTokenSetting> = {
  title: 'Components/GitHubTokenSetting',
  component: GitHubTokenSetting,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof GitHubTokenSetting>

const saved = { 'app.App.GitHubTokenStatus': () => ({ saved: true, last4: 'ab12' }) }

/** Nothing saved: an empty field, and nothing to test until something is typed. */
export const Empty: Story = {
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByText(/No token saved/)).toBeVisible()
    await expect(canvas.getByLabelText('GitHub access token')).toHaveValue('')
    await expect(canvas.getByLabelText('GitHub access token')).toHaveAttribute('type', 'password')
    await expect(canvas.getByRole('button', { name: 'Save token' })).toBeDisabled()
    await expect(canvas.getByRole('button', { name: 'Test token' })).toBeDisabled()
    await userEvent.click(canvas.getByRole('button', { name: /^More info/ }))
    await expect(canvas.getByText(/never written to mead's files/)).toBeVisible()
  },
}

export const TypedTokenCanBeTestedAndSaved: Story = {
  play: async ({ canvas, userEvent }) => {
    const field = await canvas.findByLabelText('GitHub access token')
    await userEvent.type(field, 'github_pat_11ABCDEFG0123456789')
    await expect(canvas.getByRole('button', { name: 'Save token' })).toBeEnabled()
    await userEvent.click(canvas.getByRole('button', { name: 'Test token' }))
    await expect(await canvas.findByTestId('github-token-result')).toHaveTextContent(/accepts this token.*5,000/)
  },
}

/** After saving, the field is gone and only the end of the token shows. */
export const SavedShowsOnlyTheEnd: Story = {
  parameters: { backend: saved },
  play: async ({ canvas }) => {
    await expect(await canvas.findByTestId('github-token-saved')).toHaveTextContent('Ends in ab12')
    await expect(canvas.queryByLabelText('GitHub access token')).toBeNull()
    await expect(canvas.getByRole('button', { name: 'Test token' })).toBeEnabled()
    await expect(canvas.getByRole('button', { name: 'Replace token' })).toBeVisible()
    await expect(canvas.getByRole('button', { name: 'Remove token' })).toBeVisible()
  },
}

export const SavingClearsTheField: Story = {
  parameters: {
    backend: (() => {
      let on = false
      return {
        'app.App.GitHubTokenStatus': () => ({ saved: on, last4: on ? 'wxyz' : '' }),
        'app.App.SaveGitHubToken': () => ((on = true), { saved: true, last4: 'wxyz' }),
      }
    })(),
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(await canvas.findByLabelText('GitHub access token'), 'ghp_abcdefghijklmnopqrstuvwxyz')
    await userEvent.click(canvas.getByRole('button', { name: 'Save token' }))
    await expect(await canvas.findByTestId('github-token-saved')).toHaveTextContent('wxyz')
    await expect(canvas.queryByLabelText('GitHub access token')).toBeNull()
    await expect(canvas.queryByDisplayValue(/ghp_/)).toBeNull()
  },
}

export const ReplaceShowsTheFieldAgain: Story = {
  parameters: { backend: saved },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Replace token' }))
    const field = canvas.getByLabelText('GitHub access token')
    await expect(field).toHaveValue('')
    await userEvent.type(field, 'x')
    await userEvent.click(canvas.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(canvas.queryByLabelText('GitHub access token')).toBeNull())
  },
}

export const TestsTheSavedTokenWithoutSendingItBack: Story = {
  parameters: {
    backend: {
      ...saved,
      'app.App.TestGitHubToken': (...args: unknown[]) => ({
        limit: args[0] === '' ? 5000 : 0,
        remaining: 4321,
        resets: '2026-12-28T15:30:00Z',
        authenticated: true,
      }),
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Test token' }))
    await expect(await canvas.findByTestId('github-token-result')).toHaveTextContent(
      /5,000 requests an hour, 4,321 are left/
    )
  },
}

export const AnonymousResult: Story = {
  parameters: {
    backend: {
      'app.App.TestGitHubToken': () => ({ limit: 60, remaining: 58, resets: '', authenticated: false }),
      ...saved,
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Test token' }))
    await expect(await canvas.findByTestId('github-token-result')).toHaveTextContent(/Without a token.*60 requests/)
  },
}

export const RejectedToken: Story = {
  parameters: {
    backend: { 'app.App.TestGitHubToken': fails("GitHub doesn't accept this token. It may have expired") },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(await canvas.findByLabelText('GitHub access token'), 'github_pat_11ABCDEFG0123456789')
    await userEvent.click(canvas.getByRole('button', { name: 'Test token' }))
    await expect(await canvas.findByRole('alert')).toHaveTextContent(/doesn't accept this token/)
  },
}

export const KeychainError: Story = {
  parameters: {
    backend: { 'app.App.SaveGitHubToken': fails("couldn't save the token in the Keychain: the Keychain is locked") },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(await canvas.findByLabelText('GitHub access token'), 'github_pat_11ABCDEFG0123456789')
    await userEvent.click(canvas.getByRole('button', { name: 'Save token' }))
    await expect(await canvas.findByRole('alert')).toHaveTextContent(/Keychain is locked/)
  },
}
