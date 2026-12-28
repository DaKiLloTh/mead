import { expect } from 'storybook/test'

/** The least width a table's name column may get, in CSS pixels at the default text size. */
export const MIN_NAME_WIDTH = 160

/**
 * Fails if any table in the canvas gives its name column less than `min`
 * pixels, or if a badge's text spills out of it. Used by the "panel open"
 * stories, which render a view in the width the Meadow panel leaves.
 */
export async function expectTablesReadable(root: HTMLElement, min = MIN_NAME_WIDTH) {
  const tables = [...root.querySelectorAll('table')]
  await expect(tables.length).toBeGreaterThan(0)
  for (const table of tables) {
    for (const row of table.querySelectorAll('tbody tr')) {
      const cells = [...row.children].filter(
        (c) =>
          getComputedStyle(c).display !== 'none' &&
          !c.querySelector('input[type=checkbox]') &&
          !c.hasAttribute('colspan')
      )
      if (cells.length === 0) continue
      await expect(cells[0].getBoundingClientRect().width).toBeGreaterThanOrEqual(min)
    }
  }
  for (const badge of root.querySelectorAll('.badge')) {
    await expect(badge.scrollWidth).toBeLessThanOrEqual(badge.clientWidth + 1)
  }
}
