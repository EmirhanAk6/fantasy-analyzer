import { describe, expect, it } from 'vitest'

import type { TradeItem } from '../api/types'
import { fmtReport, reportCard, reportRows, tradeDay } from './tradeReport'

const p = (name: string, gp: number, totals: Record<string, number>) => ({ id: 1, name, gp, team_games: gp, totals })
const trade = (ga: number, gb: number): TradeItem => ({
  date: '2026-12-01',
  a: { team_key: '1', team_name: 'A', gives: [p('X', ga, { PTS: 200, TOV: 10, FGM: 50, FGA: 100 })] },
  b: { team_key: '2', team_name: 'B', gives: [p('Y', gb, { PTS: 100, TOV: 5, FGM: 30, FGA: 50 }), p('Z', 0, {})] },
})

describe('takas karnesi', () => {
  it('her taraf aldığı oyuncularla karşılaştırılır; top kaybında az iyi, oran toplamdan', () => {
    const rows = reportRows(trade(8, 8), ['PTS', 'TOV', 'FG_PCT', 'DD2'], 'total')
    expect(rows.map((r) => [r.cat, r.winner])).toEqual([['PTS', 'b'], ['FG_PCT', 'a'], ['TOV', 'a']])  // DD maç kaydında yok
  })
  it('ortalama: oyuncuların maç başı değerleri toplanır, oynamayan katılmaz, oran değişmez', () => {
    const t = trade(10, 4)
    t.b.gives.push(p('W', 2, { PTS: 10, TOV: 1 }))
    const [pts, fg] = reportRows(t, ['PTS', 'FG_PCT'], 'avg')
    expect([pts.a, pts.b, pts.winner]).toEqual([30, 20, 'a'])  // 100/4 + 10/2; toplamda 110 - 200 ile B iyiydi
    expect(fg.a).toBe(0.6)
    expect(fmtReport(pts.a, 'PTS', 'avg')).toBe('30.0')
  })
  it('kopyalanan kartta her takımın aldığı oyuncular yazar', () => {
    const c = reportCard(trade(8, 8), ['PTS'], 'total')
    expect([c.a.team, c.a.players]).toEqual(['A', ['Y', 'Z']])
    expect([c.b.team, c.b.players]).toEqual(['B', ['X']])
  })
  it('kimse oynamadıysa ortalama yok', () => {
    const [r] = reportRows(trade(0, 5), ['PTS'], 'avg')
    expect([r.b, r.winner, fmtReport(r.b, 'PTS', 'avg')]).toEqual([null, null, '-'])
  })
  it('takas günü ziyaretçinin saatiyle gösterilir', () => {
    const t = { date: '2026-11-23', at: '2026-11-23T21:21:00+00:00' }
    expect(tradeDay(t, 'Europe/Istanbul')).toBe('24 Kasım')
    expect(tradeDay(t, 'America/New_York')).toBe('23 Kasım')
    expect(tradeDay({ date: '2026-11-23' }, 'Europe/Istanbul')).toBe('23 Kasım')
  })
})
