import axe from 'axe-core'
import { expect } from 'storybook/test'

/**
 * Fails when axe finds an accessibility violation in `root`. Used by stories. The page-level rules
 * (landmarks, a page title) do not apply to one component on its own.
 */
export async function expectNoA11yViolations(root: Element) {
  const result = await axe.run(root, {
    rules: {
      region: { enabled: false },
      'landmark-one-main': { enabled: false },
      'page-has-heading-one': { enabled: false },
    },
  })
  const found = result.violations.map(
    (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')} (${v.help})`
  )
  expect(found).toEqual([])
}
