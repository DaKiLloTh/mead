import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import CleanupSuggestions from './CleanupSuggestions'

const meta: Meta<typeof CleanupSuggestions> = {
  title: 'Components/CleanupSuggestions',
  component: CleanupSuggestions,
  parameters: { backend: {} },
}
export default meta

type Story = StoryObj<typeof CleanupSuggestions>

/** What mead found, with the evidence for each package, and the total it would free. */
export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('plex')).toBeVisible()
    await expect(canvas.getByText('postgresql@16')).toBeVisible()
    await expect(canvas.getByText('687.5 MiB')).toBeVisible()
    await expect(canvas.getByText(/Installed only for something you have since removed/)).toBeVisible()
    // Removing needs a pick first.
    await expect(canvas.getByRole('button', { name: 'Remove selected' })).toBeDisabled()
  },
}

/** Picking packages shows what they free and enables the removal, which asks first. */
export const Selecting: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('checkbox', { name: 'Select postgresql@16' }))
    await expect(await canvas.findByText(/Selected: 1/)).toBeVisible()
    await expect(canvas.getByRole('button', { name: /Remove selected/ })).toBeEnabled()
    await userEvent.click(canvas.getByRole('checkbox', { name: 'Select all suggestions' }))
    await expect(await canvas.findByText(/Selected: 3/)).toBeVisible()
    await userEvent.click(canvas.getByRole('checkbox', { name: 'Select all suggestions' }))
    await expect(await canvas.findByText(/Nothing selected/)).toBeVisible()
  },
}

/** What was left out, and the limits of the evidence, are one click away. */
export const HowItDecides: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByText('How mead decides'))
    await expect(await canvas.findByText(/graphviz: needed by plantuml/)).toBeVisible()
    await expect(canvas.getByText(/wget: in your Brewfile/)).toBeVisible()
    await expect(canvas.getByText(/access time/, { exact: false })).toBeInTheDocument()
  },
}
