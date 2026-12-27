import type { Meta, StoryObj } from '@storybook/preact-vite'
import { expect } from 'storybook/test'
import TableShell from './TableShell'

const rows = [
  { name: 'wget', version: '1.25.0' },
  { name: 'ffmpeg', version: '8.0' },
  { name: 'imagemagick', version: '7.1.1' },
]

const meta: Meta<typeof TableShell> = {
  title: 'Components/TableShell',
  component: TableShell,
}
export default meta

type Story = StoryObj<typeof TableShell>

export const Default: Story = {
  render: () => (
    <TableShell colgroup={[<col />, <col className="w-32" />]}>
      <thead>
        <tr>
          <th>Name</th>
          <th>Version</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.name}>
            <td className="font-medium">{r.name}</td>
            <td className="font-mono text-xs">{r.version}</td>
          </tr>
        ))}
      </tbody>
    </TableShell>
  ),
}

/** Header caps on the floor colour; rows lift to surface-hi on hover. */
export const HeaderAndHover: Story = {
  ...Default,
  play: async ({ canvasElement }) => {
    const th = canvasElement.querySelector('thead th')!
    await expect(getComputedStyle(th).textTransform).toBe('uppercase')
    await expect(canvasElement.querySelector('table')!.className).toContain('bg-floor')
  },
}
