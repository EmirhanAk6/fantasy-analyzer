import { describe, expect, it } from 'vitest'

import type { BoxDay, BoxPlayer, Player } from '../api/types'
import { dayStrip, filterRows, gameRows, matchText, playedOn, shiftStrip, sortRows } from './boxDays'

const p = (id: number, home: boolean, over: Partial<BoxPlayer> = {}): BoxPlayer => ({
  id, name: `O${id}`, home, MIN: 30, PTS: 10, REB: 5, AST: 5, STL: 1, BLK: 0, FG3M: 1, FGM: 4, FGA: 9, FTM: 1, FTA: 2, TOV: 2, ...over,
})
const day: BoxDay = {
  date: '2026-12-26',
  games: [{ home: 'DEN', away: 'OKC', home_score: 100, away_score: 110,
    players: [p(1, true, { PTS: 31, FGM: 12, FGA: 18, TOV: 5 }), p(2, false, { PTS: 38, FGM: 15, FGA: 30, TOV: 3 }), p(3, false, { PTS: 2, FGM: 1, FGA: 1, TOV: 0 })] }],
}
const byId = new Map([
  [1, { PLAYER_ID: 1, FANTASY_TEAM: 'Benim', PTS: 30 } as unknown as Player],
  [2, { PLAYER_ID: 2, FANTASY_TEAM: 'Rakip', PTS: 30 } as unknown as Player],
  [3, { PLAYER_ID: 3, FANTASY_TEAM: 'Free Agent', PTS: 5 } as unknown as Player],
])
const rows = gameRows(day.date, day.games[0], byId, ['PTS'])
const ids = (r: { id: number }[]) => r.map((x) => x.id)

describe('oynanan maçlar', () => {
  it('satır: takım, rakip, galibiyet ve fantazi takımı', () => {
    expect(rows[0]).toMatchObject({ team: 'DEN', owner: 'Benim', log: { opp: 'OKC', home: true, wl: 'L', PTS: 31 } })
    expect(rows[1]).toMatchObject({ team: 'OKC', log: { opp: 'DEN', home: false, wl: 'W' } })
    expect(rows[2].owner).toBe('')
    expect(matchText(rows[0].team, rows[0].log)).toBe('DEN vs OKC')
    expect(matchText(rows[1].team, rows[1].log)).toBe('OKC @DEN')
    expect(gameRows(day.date, day.games[0], new Map(), ['PTS'])[0]).toMatchObject({ owner: '', avg: {} })
  })
  it('süzme', () => {
    expect(ids(filterRows(rows, 'mine', 'Benim'))).toEqual([1])
    expect(ids(filterRows(rows, 'league', 'Benim'))).toEqual([1, 2])
    expect(ids(filterRows(rows, 'free', 'Benim'))).toEqual([3])
    expect(filterRows(rows, 'mine', '')).toEqual([])
  })
  it('sıralama: top kaybında az olan, yüzdede hacim', () => {
    expect(ids(sortRows(rows, 'PTS'))).toEqual([2, 1, 3])
    expect(ids(sortRows(rows, 'TOV'))).toEqual([3, 2, 1])
    expect(ids(sortRows(rows, 'FG_PCT'))).toEqual([1, 3, 2])
  })
  it('gün şeridi son maç gününü geçmez', () => {
    expect(dayStrip('2026-12-26')).toEqual(['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'])
    expect(shiftStrip('2026-12-26', -1, '2026-12-26')).toBe('2026-12-19')
    expect(shiftStrip('2026-12-22', 1, '2026-12-26')).toBe('2026-12-26')
  })
  it('takvim: oynadı, oynamadı, kayıt yok', () => {
    expect(playedOn(day, 1, 'DEN')).toMatchObject({ PTS: 31, opp: 'OKC' })
    expect(playedOn(day, 9, 'DEN')).toBe('dnp')
    expect(playedOn(day, 9, 'BOS')).toBeUndefined()
    expect(playedOn(undefined, 1, 'DEN')).toBeUndefined()
  })
})
