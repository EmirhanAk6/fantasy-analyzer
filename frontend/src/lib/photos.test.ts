import { describe, expect, it } from 'vitest'

import { headshotUrl, initials } from './photos'

describe('photos', () => {
  it('headshotUrl', () => {
    expect(headshotUrl(2544)).toBe('https://cdn.nba.com/headshots/nba/latest/260x190/2544.png')
  })

  it('initials', () => {
    expect(initials('LeBron James')).toBe('LJ')
    expect(initials('Nikola Jokić')).toBe('NJ')
    expect(initials('Gary Trent Jr.')).toBe('GT')
    expect(initials('Kelly Oubre III')).toBe('KO')
    expect(initials('Nenê')).toBe('N')
    expect(initials('  ')).toBe('?')
  })
})
