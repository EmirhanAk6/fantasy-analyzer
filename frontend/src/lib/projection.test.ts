import { describe, expect, it } from 'vitest'

import type { MatchupTeam, Player, ScheduleGame } from '../api/types'
import { catOdds, currentRatio, duel, gamesText, isTossUp, pctText, phi, projectedStats, projectTeam } from './projection'
import { byTeam, weekDays } from './schedule'

const CATS = ['FG%', 'PTS', 'TO']
const team = (stats: Record<string, string>): MatchupTeam => ({ team_key: '1', name: 'A', stats, wins: 0, ties: 0 })
const player = (over: Partial<Player> = {}): Player => {
  const s: Record<string, number> = { PTS: 20, TOV: 2, FGM: 8, FGA: 16 }
  const p: Player = {
    PLAYER_ID: 1, PLAYER_NAME: 'P', TEAM_ABBREVIATION: 'LAL', FANTASY_TEAM: 'A', POSITION: 'G', TOTAL_Z: 0, GP: 10, GP_L15: 5, GP_ROS: 50,
    GP_REMAINING: 50, GP_MISSED_INJ: 0, INJ_STATUS: '', INJ_TYPE: null, INJ_RETURN: null, INJ_NOTE: null, AV_OTHER: 1, AV_B2B: 0.5, ...over,
  }
  for (const [k, v] of Object.entries(s)) { p[k] = v; p[`${k}_ROS`] = v * 50 }
  return p
}
const GAMES: ScheduleGame[] = [
  ['2026-12-21', 'LAL', 'NYK', '2026-12-22T00:00:00Z'],
  ['2026-12-25', 'LAL', 'BOS', '2026-12-26T00:00:00Z'],
  ['2026-12-26', 'LAL', 'CHI', '2026-12-27T00:00:00Z'],
]
const sched = byTeam(GAMES), days = weekDays('2026-12-25'), now = new Date('2026-12-25T10:00:00Z')
const project = (stats: Record<string, string>, p: Player[] = [player()], at = now) => projectTeam(team(stats), p, sched, days, ['G'], at, CATS)

describe('takım tahmini', () => {
  it('şu anki değere sadece kalan maçları ekler; back-to-back oynama oranıyla', () => {
    const r = project({ 'FG%': '.400', 'FGM/A*': '40/100', PTS: '100', TO: '10' })
    expect(r.gamesLeft).toBe(2)
    expect(r.cats.PTS!.mean).toBeCloseTo(100 + 20 + 10)
    // 40/100 + (8/16 + 4/8)
    expect(r.cats.FG_PCT!.mean).toBeCloseTo(52 / 124)
  })
  it('hafta bitince değer kesin', () => {
    const r = project({ 'FG%': '.400', 'FGM/A*': '40/100', PTS: '100', TO: '10' }, [player()], new Date('2026-12-28T10:00:00Z'))
    expect(r.cats.PTS).toMatchObject({ mean: 100, var: 0 })
    expect(r.cats.FG_PCT!.mean).toBeCloseTo(0.4)
  })
  it('sakat oyuncunun maçı sayılmaz', () => {
    expect(project({ PTS: '100' }, [player({ INJ_STATUS: 'Out', INJ_GAMES_LEFT: 2 })]).gamesLeft).toBe(0)
  })
  it('isabet/deneme iki biçimde de okunur', () => {
    expect(currentRatio({ 'FGM/A*': '40/100' }, 'FGM', 'FGA')).toEqual([40, 100])
    expect(currentRatio({ 'FGM*': '40', 'FGA*': '100' }, 'FGM', 'FGA')).toEqual([40, 100])
    expect(currentRatio({ 'FG%': '.4' }, 'FGM', 'FGA')).toBeNull()
  })
  it('tahmin eşleşme tablosu biçimine yazılır', () => {
    const t = team({ 'FG%': '.400', 'FGM/A*': '40/100', PTS: '100', TO: '10' })
    expect(projectedStats(t, project(t.stats as Record<string, string>), CATS).stats).toMatchObject({ PTS: '130', 'FG%': '.419' })
  })
})

describe('ihtimaller', () => {
  const at = (mean: number, v: number) => ({ cur: null, mean, var: v })
  it('normal dağılım', () => {
    expect(phi(0)).toBeCloseTo(0.5)
    expect(phi(1.96)).toBeCloseTo(0.975, 3)
    expect(phi(-1)).toBeCloseTo(0.1587, 3)
  })
  it('üç ihtimalin toplamı 1; top kaybında az olan iyi', () => {
    const o = catOdds('STL', at(20, 9), at(18, 9))
    expect(o.win + o.tie + o.lose).toBeCloseTo(1)
    expect(o.win).toBeGreaterThan(o.lose)
    expect(catOdds('TOV', at(20, 9), at(18, 9)).win).toBeCloseTo(o.lose)
  })
  it('maç kalmadıysa sonuç kesin', () => {
    expect(catOdds('PTS', at(100, 0), at(99, 0))).toEqual({ win: 1, tie: 0, lose: 0 })
    expect(catOdds('PTS', at(99, 0), at(99, 0)).tie).toBe(1)
  })
  it('eşit takımlarda hafta ihtimali simetrik, beklenen skor kategorilerin toplamı', () => {
    const a = { gamesLeft: 5, cats: { PTS: at(100, 50), REB: at(50, 20), AST: at(30, 10) } }
    const d = duel(a, a)
    expect(d.match.win).toBeCloseTo(d.match.lose)
    expect(d.match.win + d.match.tie + d.match.lose).toBeCloseTo(1)
    expect(d.expected.w + d.expected.l + d.expected.t).toBeCloseTo(3)
    expect(isTossUp(d.cats.PTS)).toBe(true)
  })
  it('kesin olmayan sonuç %0 / %100 yazmaz', () => {
    expect([pctText(0.999), pctText(0.001), pctText(1), pctText(0.714)]).toEqual(['>%99', '<%1', '%100', '%71'])
  })
})

it('kalan maç yazısı: sakatların maçı ayrı', () => {
  expect(gamesText(34, 40)).toBe('34 maç kaldı · sakatlar dönerse +6')
  expect(gamesText(34, 34)).toBe('34 maç kaldı')
})
