import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import Collections from './Collections'

const meta: Meta<typeof Collections> = {
  title: 'Views/Collections',
  component: Collections,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof Collections>

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Browsers')).toBeVisible()
  },
}

// Names come from Go in English; a translation overrides them.
export const Translated: Story = {
  parameters: {
    backend: {
      'app.App.GetCollections': () => [
        { name: 'Web Dev', description: 'Node and friends.', packages: [{ name: 'node', isCask: false }] },
      ],
    },
  },
  play: async ({ canvas }) => {
    const { default: i18n } = await import('../i18n')
    await i18n.changeLanguage('ru')
    await expect(await canvas.findByText('Веб-разработка')).toBeVisible()
    await i18n.changeLanguage('en')
  },
}
