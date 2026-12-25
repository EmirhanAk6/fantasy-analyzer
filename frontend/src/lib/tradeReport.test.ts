import { describe, expect, it } from 'vitest'

import type { TradeItem } from '../api/types'
import { judge, tradeDay } from './tradeReport'

const p = (name: string, gp: number, totals: Record<string, number>) => ({ id: 1, name, gp, team_games: gp, totals })
const trade = (ga: number, gb: number): TradeItem => ({
  date: '2026-12-01',
  a: { team_key: '1', team_name: 'A', gives: [p('X', ga, { PTS: 200, TOV: 10, FGM: 50, FGA: 100 })] },
  b: { team_key: '2', team_name: 'B', gives: [p('Y', gb, { PTS: 100, TOV: 5, FGM: 30, FGA: 50 }), p('Z', 0, {})] },
})

describe('takas karnesi', () => {
  it('her taraf aldığı oyuncularla değerlendirilir; top kaybında az iyi, oran toplamdan', () => {
    const v = judge(trade(8, 8), ['PTS', 'TOV', 'FG_PCT', 'DD2'])
    expect(v.rows.map((r) => [r.cat, r.winner])).toEqual([['PTS', 'b'], ['FG_PCT', 'a'], ['TOV', 'a']])  // DD maç kaydında yok
    expect([v.winner, v.winsA, v.winsB]).toEqual(['a', 2, 1])
  })
  it('takas günü ziyaretçinin saatiyle gösterilir', () => {
    const t = { date: '2026-11-23', at: '2026-11-23T21:21:00+00:00' }
    expect(tradeDay(t, 'Europe/Istanbul')).toBe('24 Kasım')
    expect(tradeDay(t, 'America/New_York')).toBe('23 Kasım')
    expect(tradeDay({ date: '2026-11-23' }, 'Europe/Istanbul')).toBe('23 Kasım')
  })
  it('az maç oynandıysa karar verilmez', () => {
    expect(judge(trade(3, 2), ['PTS']).winner).toBe('early')
  })
})
