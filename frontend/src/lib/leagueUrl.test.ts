import { describe, expect, it } from 'vitest'

import { leagueFromSearch, parseLeagueId, placeToRestore, rememberLeague, searchWithLeague } from './leagueUrl'

describe('leagueUrl', () => {
  it('parseLeagueId', () => {
    expect(parseLeagueId(' 37808 ')).toBe('37808')
    expect(parseLeagueId('https://basketball.fantasysports.yahoo.com/nba/37808')).toBe('37808')
    expect(parseLeagueId('basketball.fantasysports.yahoo.com/nba/37808/3?x=1')).toBe('37808')
    expect(parseLeagueId('abc')).toBeNull()
    expect(parseLeagueId('')).toBeNull()
    expect(parseLeagueId('1234567890123')).toBeNull()
  })

  it('leagueFromSearch', () => {
    expect(leagueFromSearch('?lig=123')).toBe('123')
    expect(leagueFromSearch('?x=1&lig=45')).toBe('45')
    expect(leagueFromSearch('?lig=12a')).toBe('')
    expect(leagueFromSearch('')).toBe('')
  })

  it('searchWithLeague', () => {
    expect(searchWithLeague('', '123')).toBe('?lig=123')
    expect(searchWithLeague('?x=1&lig=9', '123')).toBe('?x=1&lig=123')
    expect(searchWithLeague('?lig=9', '')).toBe('')
  })

  it('rememberLeague', () => {
    const list = [{ id: '1', name: 'A' }, { id: '2', name: 'B' }]
    expect(rememberLeague(list, { id: '2', name: 'B2' })).toEqual([{ id: '2', name: 'B2' }, { id: '1', name: 'A' }])
    const many = Array.from({ length: 10 }, (_, i) => ({ id: String(i), name: `L${i}` }))
    expect(rememberLeague(many, { id: 'x', name: 'X' })).toHaveLength(8)
  })

  it('placeToRestore', () => {
    const last = { league: '123', tab: 'eslesmeler' }
    expect(placeToRestore('', '', last)).toEqual(last)
    expect(placeToRestore('', 'karsilastir', last)).toEqual({ league: '123', tab: 'karsilastir' })
    expect(placeToRestore('456', '', last)).toBeNull()  // link öncelikli
    expect(placeToRestore('', '', { league: '', tab: 'oyuncular' })).toBeNull()  // en son başlangıç sayfasındaydı
    expect(placeToRestore('', '', null)).toBeNull()
  })
})
