import { describe, expect, it } from 'vitest'

import type { Cat, Player } from '../api/types'
import { catVal, currentZ, fmtCat, groupVal, leagueRank, orderCats, teamTotals, tradeCategories, tradeImpact } from './stats'

// 3P% ve DD'li lig (3PTM yok)
const CATS: Cat[] = ['FG_PCT', 'FT_PCT', 'FG3_PCT', 'PTS', 'REB', 'AST', 'STL', 'BLK', 'TOV', 'DD2']

const player = (id: number, team: string, over: Partial<Player> = {}): Player => ({
  PLAYER_ID: id, PLAYER_NAME: `P${id}`, TEAM_ABBREVIATION: 'TST', FANTASY_TEAM: team, POSITION: 'G', TOTAL_Z: 0,
  GP: 10, GP_L15: 5, GP_ROS: 60, GP_REMAINING: 70, GP_MISSED_INJ: 0,
  INJ_STATUS: '', INJ_TYPE: null, INJ_RETURN: null, INJ_NOTE: null,
  PTS: 20, REB: 5, AST: 5, STL: 1, BLK: 1, TOV: 2, FG3M: 2, FG3A: 5, FGM: 8, FGA: 16, FTM: 4, FTA: 5,
  FG3_PCT: 0.4, FG3_PCT_L15: 0.5, DD2: 0.3, DD2_TOT: 3, DD2_ROS: 18,
  FG3M_TOT: 20, FG3A_TOT: 50,
  PTS_Z: 1, FG3M_Z: 5, FG3_PCT_Z: 0.5, DD2_Z: 0.25, TOV_Z: -0.5,
  ...over,
})

describe('lig kategorileri', () => {
  it('orderCats gösterim sırası, TOV en sonda', () => {
    expect(orderCats(CATS)).toEqual(['PTS', 'REB', 'AST', 'STL', 'BLK', 'DD2', 'FG_PCT', 'FT_PCT', 'FG3_PCT', 'TOV'])
  })

  it('currentZ sadece ligin kategorileri (3PTM sayılmaz)', () => {
    const p = player(1, 'A')
    expect(currentZ(p, [], 'avg', CATS)).toBeCloseTo(1 + 0.5 + 0.25 - 0.5)
    expect(currentZ(p, [], 'avg')).toBeCloseTo(1 + 5 - 0.5)  // varsayılan 9 kategori
    expect(currentZ(p, ['DD2'], 'avg', CATS)).toBeCloseTo(1)
  })

  it('oranlar: maç başı hazır değer, toplamda isabet/deneme', () => {
    const p = player(1, 'A')
    expect(catVal(p, 'FG3_PCT', 'avg')).toBe(0.4)
    expect(catVal(p, 'FG3_PCT', 'l15')).toBe(0.5)
    expect(catVal(p, 'FG3_PCT', 'tot')).toBeCloseTo(20 / 50)
    expect(catVal(p, 'DD2', 'tot')).toBe(3)
  })

  it('fmtCat', () => {
    expect(fmtCat(0.4, 'FG3_PCT', 'avg')).toBe('40.0%')
    expect(fmtCat(2.456, 'ATO', 'avg')).toBe('2.46')
    expect(fmtCat(0.3, 'DD2', 'avg')).toBe('0.30')
    expect(fmtCat(18, 'DD2', 'ros')).toBe('18')
    expect(fmtCat(null, 'FG3_PCT', 'avg')).toBe('-')
  })

  it('takım 3P% toplamlardan (yüzdelerin ortalaması değil)', () => {
    const g = [player(1, 'A', { FG3M: 1, FG3A: 2 }), player(2, 'A', { FG3M: 3, FG3A: 10 })]
    expect(groupVal(g, 'FG3_PCT', 'avg')).toBeCloseTo(4 / 12)
    expect(groupVal([player(3, 'A', { FG3A: 0 })], 'FG3_PCT', 'avg')).toBeNull()
  })

  it('takas karşılaştırması ligin kategorileriyle', () => {
    const rows = tradeCategories([player(1, 'A', { DD2: 0.6 })], [player(2, 'B', { DD2: 0.2 })], 'avg', CATS)
    expect(rows.map((r) => r.label)).toEqual(['PTS', 'REB', 'AST', 'STL', 'BLK', 'DD', 'TOV', 'FG%', 'FT%', '3P%'])
    const dd = rows.find((r) => r.label === 'DD')!
    expect(dd.good).toBe(true)
    expect(rows.find((r) => r.label === '3P%')!.subA).toBe('2.0/5.0')
  })

  it('takas sonrası sıralar ligin kategorileriyle; A/T yüksek olan iyi', () => {
    const players = [
      player(1, 'A', { AST: 8, TOV: 2 }), player(2, 'B', { AST: 4, TOV: 4 }), player(3, 'C', { AST: 6, TOV: 2 }),
    ]
    const cats: Cat[] = ['PTS', 'ATO', 'TOV']
    const all = ['A', 'B', 'C'].map((t) => teamTotals(players, t, [], 'avg', cats))
    expect(all[0].cats.ATO).toBe(4)
    expect(leagueRank(all, 'A', 'ATO')).toBe(1)
    expect(leagueRank(all, 'B', 'ATO')).toBe(3)
    const impact = tradeImpact(players, [1], [2], 'B', 'A', [], 'avg', {}, cats)
    const b = impact.find((t) => t.team === 'B')!
    expect(b.rows.map((r) => r.cat)).toEqual(['PTS', 'ATO', 'TOV'])
    expect(b.rows.find((r) => r.cat === 'ATO')!.rankAfter).toBe(1)
  })
})
