import { expect, it } from 'vitest'
import { duration, formatBytes } from './format'

it('formats sizes the way Finder does', () => {
  expect(formatBytes(0)).toBe('0 bytes')
  expect(formatBytes(999)).toBe('999 bytes')
  expect(formatBytes(1200)).toBe('1.2 KB')
  expect(formatBytes(464_000_000)).toBe('464 MB')
  expect(formatBytes(2_500_000_000)).toBe('2.5 GB')
  expect(formatBytes(5e15)).toBe('5000 TB')
})

it('formats durations', () => {
  expect(duration(0, 4_000)).toBe('4s')
  expect(duration(0, 75_000)).toBe('1m 15s')
  expect(duration(5, 0)).toBe('0s')
})
