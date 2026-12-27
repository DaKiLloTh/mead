import { describe, expect, it } from 'vitest'
import { collectionKey } from './collectionText'

describe('collectionKey', () => {
  it('camel-cases names', () => {
    expect(collectionKey('Web Dev')).toBe('webDev')
    expect(collectionKey('Systems & Rust')).toBe('systemsRust')
    expect(collectionKey('Databases')).toBe('databases')
  })
  it('gives an empty key for a name with no letters', () => {
    expect(collectionKey('&&')).toBe('')
  })
})
