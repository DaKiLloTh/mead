import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect, fn, userEvent } from 'storybook/test'
import DeprecationCard, { DeprecationNotice } from './DeprecationCard'

const meta: Meta<typeof DeprecationCard> = {
  title: 'Components/DeprecationCard',
  component: DeprecationCard,
  args: {
    installed: true,
    onOpenReplacement: fn(),
    onSwitch: fn(),
    deprecation: {
      disabled: false,
      reason: 'repo_archived',
      deprecatedOn: '2025-07-19',
      disableOn: '2099-07-19',
      replacement: 'mise',
      replacementIsCask: false,
    },
  },
}
export default meta

type Story = StoryObj<typeof DeprecationCard>

export const Deprecated: Story = {
  play: async ({ canvas, args }) => {
    await expect(await canvas.findByRole('status', { name: 'Deprecated' })).toBeVisible()
    // Reachable from the keyboard.
    const switchTo = canvas.getByRole('button', { name: 'Switch to mise' })
    switchTo.focus()
    await userEvent.keyboard('{Enter}')
    await expect(args.onSwitch).toHaveBeenCalledOnce()
    await userEvent.click(canvas.getByRole('button', { name: 'mise' }))
    await expect(args.onOpenReplacement).toHaveBeenCalledOnce()
  },
}

export const Disabled: Story = {
  args: {
    deprecation: {
      disabled: true,
      reason: 'fails_gatekeeper_check',
      deprecatedOn: '',
      disableOn: '2026-09-01',
      replacement: '',
      replacementIsCask: false,
    },
  },
  play: async ({ canvas }) => {
    const card = await canvas.findByRole('status', { name: 'Disabled' })
    await expect(card).toHaveTextContent('macOS Gatekeeper would block it')
    await expect(card).toHaveTextContent('Disabled on Sep 1, 2026.')
    await expect(canvas.queryByRole('button')).toBeNull()
  },
}

export const NotInstalled: Story = {
  args: { installed: false },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('button', { name: 'Install mise' })).toBeVisible()
  },
}

export const FreeTextReasonAndLongReplacement: Story = {
  args: {
    deprecation: {
      disabled: false,
      reason: 'needs end-of-life Qt 5, which no longer gets security fixes and does not build on current macOS',
      deprecatedOn: '2026-01-01',
      disableOn: '',
      replacement: 'a-very-long-replacement-formula-name-that-keeps-going-and-going',
      replacementIsCask: false,
    },
  },
}

/** The one-line version used in Installed and Updates rows. */
export const Notice: StoryObj<typeof DeprecationNotice> = {
  render: () => (
    <div className="w-80 space-y-2 p-2">
      <DeprecationNotice
        deprecation={{
          disabled: false,
          reason: 'unmaintained',
          deprecatedOn: '2025-01-02',
          disableOn: '2099-01-02',
          replacement: 'mise',
          replacementIsCask: false,
        }}
      />
      <DeprecationNotice
        deprecation={{
          disabled: true,
          reason: 'discontinued',
          deprecatedOn: '',
          disableOn: '',
          replacement: '',
          replacementIsCask: false,
        }}
      />
    </div>
  ),
  play: async ({ canvas }) => {
    const [first, second] = await canvas.findAllByTestId('deprecation-notice')
    await expect(first).toHaveTextContent('Deprecated: nobody maintains it any more. Use mise.')
    await expect(second).toHaveTextContent('Disabled: it was discontinued.')
  },
}
