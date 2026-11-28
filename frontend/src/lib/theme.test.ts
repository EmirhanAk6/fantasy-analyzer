import { describe, expect, it } from 'vitest'

import { initialTheme } from './theme'

describe('tema', () => {
  it('kayıtlı tercih önce, yoksa sistemin tercihi', () => {
    expect(initialTheme('light', false)).toBe('light')
    expect(initialTheme('dark', true)).toBe('dark')
    expect(initialTheme(null, true)).toBe('light')
    expect(initialTheme(null, false)).toBe('dark')
    expect(initialTheme('mor', true)).toBe('light')
  })
})
