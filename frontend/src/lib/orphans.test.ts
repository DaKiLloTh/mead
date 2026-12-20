import { describe, expect, it } from 'vitest'
import { orphansIn } from './orphans'

describe('orphansIn', () => {
  it('reads the names under the heading and skips warnings', () => {
    expect(
      orphansIn([
        'Warning: Skipping some/tap because it is not trusted.',
        '==> Would autoremove 3 unneeded formulae:',
        'jq',
        'openssl@3',
        'Warning: something else',
        'azure/bicep/bicep',
        '',
      ])
    ).toEqual(['jq', 'openssl@3', 'azure/bicep/bicep'])
  })

  it('is empty when there are no orphans', () => {
    expect(orphansIn([])).toEqual([])
    expect(orphansIn(['jq'])).toEqual([])
  })
})
