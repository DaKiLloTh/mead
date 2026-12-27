import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import SearchResultCard from './SearchResultCard'

const meta: Meta<typeof SearchResultCard> = {
  title: 'Components/SearchResultCard',
  component: SearchResultCard,
  argTypes: {
    result: { control: false },
    installed: { control: 'boolean' },
    busy: { control: 'boolean' },
    onOpenDetail: { control: false },
    onInstall: { control: false },
  },
  args: {
    result: {
      name: 'wget',
      isCask: false,
      desc: 'Internet file retriever',
      homepage: 'https://www.gnu.org/software/wget/',
      version: '1.25.0',
      tap: 'homebrew/core',
      deprecated: false,
      disabled: false,
      autoUpdates: false,
      installs: 0,
      growth: 0,
    },
    installed: false,
    busy: false,
  },
}
export default meta

type Story = StoryObj<typeof SearchResultCard>

export const NotInstalled: Story = {}

export const Installed: Story = {
  args: { installed: true },
  play: async ({ canvas }) => {
    // The pill matches the size of the type badge beside the title.
    const installed = await canvas.findByText('installed')
    await expect(installed.closest('.badge')).toHaveClass('badge-sm')
    await expect(canvas.getByText('formula')).toHaveClass('badge-sm')
  },
}

export const InstallInProgress: Story = {
  args: { busy: true },
}

export const Cask: Story = {
  args: {
    result: {
      name: 'visual-studio-code',
      isCask: true,
      desc: 'Code editing. Redefined.',
      homepage: 'https://code.visualstudio.com/',
      version: '1.94.0',
      tap: 'homebrew/cask',
      deprecated: false,
      disabled: false,
      autoUpdates: true,
      installs: 0,
      growth: 0,
    },
  },
}

export const NonStandardTap: Story = {
  args: {
    result: {
      name: 'some-third-party-formula',
      isCask: false,
      desc: 'From a tap Homebrew itself does not vet',
      homepage: '',
      version: '0.3.1',
      tap: 'someuser/tap',
      deprecated: false,
      disabled: false,
      autoUpdates: false,
      installs: 0,
      growth: 0,
    },
  },
}

export const DeprecatedAndDisabled: Story = {
  args: {
    result: {
      name: 'old-formula',
      isCask: false,
      desc: 'No longer maintained',
      homepage: '',
      version: '2.1.0',
      tap: 'homebrew/core',
      deprecated: true,
      disabled: true,
      autoUpdates: false,
      installs: 0,
      growth: 0,
    },
  },
}

export const Rising: Story = {
  args: {
    result: {
      name: 'a-package-with-a-really-quite-long-name-that-might-wrap-on-narrow-windows',
      isCask: false,
      desc: 'Growing fast over the last month',
      homepage: 'https://example.com',
      version: '3.2.1',
      tap: 'homebrew/core',
      deprecated: false,
      disabled: false,
      autoUpdates: false,
      installs: 1234567,
      growth: 233,
    },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('+233%')).toBeVisible()
    await expect(canvas.getByText('1.2M installs')).toBeVisible()
  },
}
