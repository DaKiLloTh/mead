import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, fn, userEvent, waitFor } from 'storybook/test'
import { fakePackage } from '../../.storybook/mocks/wailsApi'
import RenamedPackages from './RenamedPackages'

const migrate = fn(() => 'story-job')

const renamed = [
  fakePackage('certifi', false, { renamedFrom: 'python-certifi' }),
  fakePackage('gcloud-cli', true, { renamedFrom: 'google-cloud-sdk' }),
  fakePackage('git', false),
]

const meta: Meta<typeof RenamedPackages> = {
  title: 'Components/RenamedPackages',
  component: RenamedPackages,
  parameters: { backend: { 'app.App.ListInstalled': () => renamed, 'app.App.MigrateRenamed': migrate } },
  beforeEach: () => migrate.mockClear(),
  decorators: [(Story) => <div className="p-4 max-w-2xl">{Story()}</div>],
}
export default meta

type Story = StoryObj<typeof RenamedPackages>

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Installed as python-certifi')).toBeVisible()
    await expect(canvas.getByText('Installed as google-cloud-sdk')).toBeVisible()
    await expect(canvas.queryByText('git')).toBeNull()
  },
}

/** The confirm is stubbed to accept, so the button runs `brew migrate` with the old name. */
export const MoveRunsMigrate: Story = {
  play: async ({ canvas }) => {
    const button = await canvas.findByRole('button', { name: 'Move python-certifi to certifi' })
    button.focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(migrate).toHaveBeenCalledWith('python-certifi', false))
  },
}

export const MoveCask: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Move google-cloud-sdk to gcloud-cli' }))
    await waitFor(() => expect(migrate).toHaveBeenCalledWith('google-cloud-sdk', true))
  },
}

/** Nothing renamed, so nothing is drawn. */
export const NothingRenamed: Story = {
  parameters: { backend: { 'app.App.ListInstalled': () => [fakePackage('git', false)] } },
  play: async ({ canvasElement, canvas }) => {
    await waitFor(() => expect(canvasElement.querySelector('section')).toBeNull())
    await expect(canvas.queryByText('Renamed packages')).toBeNull()
  },
}

export const LongNames: Story = {
  parameters: {
    backend: {
      'app.App.ListInstalled': () => [
        fakePackage('a-formula-with-a-really-long-name-that-keeps-going@1.2.3.4.5', false, {
          renamedFrom: 'the-previous-name-was-just-as-long-and-also-kept-going-and-going',
        }),
      ],
    },
  },
  decorators: [(Story) => <div className="p-4 w-80">{Story()}</div>],
  play: async ({ canvasElement, canvas }) => {
    await canvas.findByText(/Installed as the-previous-name/)
    const box = canvasElement.querySelector('section')!
    await expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth)
  },
}
