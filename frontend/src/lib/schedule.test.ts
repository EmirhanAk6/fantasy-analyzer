import { describe, expect, it } from 'vitest'

import type { Player, ScheduleGame } from '../api/types'
import { byTeam, gamesOut, healthyGamesLeft, lineup, playerGames, todayEt, unplayedShare, weekDays, weekPlan } from './schedule'
import { startingSlots } from './positions'

const pl = (id: number, team: string, pos: string, z = 0, over: Partial<Player> = {}): Player => ({
  PLAYER_ID: id, PLAYER_NAME: `P${id}`, TEAM_ABBREVIATION: team, FANTASY_TEAM: 'A', POSITION: pos, TOTAL_Z: z, GP: 10, GP_L15: 5,
  GP_ROS: 50, GP_REMAINING: 50, GP_MISSED_INJ: 0, INJ_STATUS: '', INJ_TYPE: null, INJ_RETURN: null, INJ_NOTE: null, PTS_Z: z, ...over,
})
const GAMES: ScheduleGame[] = [
  ['2026-12-23', 'LAL', 'BOS', '2026-12-24T00:00:00Z'],
  ['2026-12-21', 'LAL', 'NYK', '2026-12-22T00:00:00Z'],
  ['2026-12-22', 'BOS', 'LAL', '2026-12-23T00:00:00Z'],
  ['2026-12-28', 'LAL', 'NYK', '2026-12-29T00:00:00Z'],
]
const WEEK = weekDays('2026-12-25')
const MON = new Date('2026-12-21T15:00:00Z')

describe('günler', () => {
  it('hafta pazartesi başlar; pazar günü de aynı haftadadır', () => {
    expect(WEEK[0]).toBe('2026-12-21')
    expect(WEEK[6]).toBe('2026-12-27')
    expect(weekDays('2026-12-27')[0]).toBe('2026-12-21')
    expect(weekDays('2026-12-25', 1)[0]).toBe('2026-12-28')
  })
  it('gün ABD Doğu saatine göre: İstanbul sabahı hâlâ önceki gün', () => {
    expect(todayEt(new Date('2026-12-25T02:45:00+03:00'))).toBe('2026-12-24')
  })
})

describe('takvim', () => {
  const sched = byTeam(GAMES)
  it('sıralar ve arka arkaya geceyi işaretler', () => {
    expect(sched.get('LAL')!.map((g) => [g.date, g.b2b])).toEqual([
      ['2026-12-21', false], ['2026-12-22', true], ['2026-12-23', true], ['2026-12-28', false]])
  })
  it('maçın kalan payı başlangıca göre', () => {
    const g = { date: '2026-12-21', start: '2026-12-22T00:00:00Z' }
    expect(unplayedShare(g, MON)).toBe(1)
    expect(unplayedShare(g, new Date('2026-12-22T01:15:00Z'))).toBeCloseTo(0.5)
    expect(unplayedShare(g, new Date('2026-12-22T05:00:00Z'))).toBe(0)
  })
  it('sakat oyuncu dönüşüne kadarki maçları kaçırır, oynanmışlar sayılmaz', () => {
    const p = pl(1, 'LAL', 'G', 0, { INJ_STATUS: 'Out', INJ_GAMES_LEFT: 1 })
    const now = new Date('2026-12-22T15:00:00Z')  // pazartesi maçı bitti
    expect(playerGames(p, sched, WEEK, now).map((g) => [g.left, g.out])).toEqual([[0, false], [1, true], [1, false]])
    expect(gamesOut(pl(1, 'LAL', 'G', 0, { INJ_STATUS: 'Day-To-Day', GP_MISSED_INJ: 1 }), [], '')).toBe(0)
    expect(gamesOut(pl(1, 'LAL', 'G', 0, { INJ_STATUS: 'Out For Season' }), [], '')).toBe(Infinity)
    // Aktif kadroda Out: dönüş tarihinden önceki maçlar kaçar (LAL: 21, 22, 23 Aralık), dönüşü bugünse oynar
    const left = (over: Partial<Player>) => healthyGamesLeft([pl(1, 'LAL', 'G', 0, { INJ_STATUS: 'Out', ON_IL: false, ...over })], sched, WEEK, ['G'], MON)
    expect(left({ INJ_RETURN: '2026-12-21' })).toBe(3)   // bugün dönebilir
    expect(left({ INJ_RETURN: '2026-12-22' })).toBe(2)   // bugün yok, sonra var
    expect(left({ INJ_RETURN: '2027-01-04' })).toBe(0)   // en az bir hafta yok
    expect(left({ INJ_RETURN: '2026-12-18' })).toBe(2)   // tarihi geçmiş, hâlâ Out: bugün yok
    expect(left({})).toBe(2)                             // tarih yok: sıradaki maçı kaçırır
    expect(left({ INJ_STATUS: 'Out For Season' })).toBe(0)
    // Sunucunun günü ABD'den ileride olsa da (INJ_GAMES_LEFT bir maç eksik) tarih geçerli
    expect(left({ INJ_RETURN: '2026-12-23', INJ_GAMES_LEFT: 1 })).toBe(1)
    // IL yerindeki oyuncu yarın dönecek olsa da, sağlam görünse de sayılmaz
    for (const st of ['Out', 'Day-To-Day', '']) {
      const il = pl(1, 'LAL', 'G', 9, { INJ_STATUS: st, INJ_GAMES_LEFT: 1, ON_IL: true })
      expect(weekPlan([il, pl(2, 'LAL', 'G')], sched, WEEK, ['G', 'UTIL'], MON).usable).toBe(3)
    }
  })
})

describe('diziliş', () => {
  it('lig ayarından slotlar; yedek ve IL sayılmaz', () => {
    expect(startingSlots({ active: 5, il: 1, il_statuses: [], positions: ['PG', 'SF', 'C', 'Util', 'BN', 'IL+'] })).toEqual(['PG', 'SF', 'C', 'UTIL'])
    expect(startingSlots(null)).toHaveLength(10)
  })
  it('iyi oyuncu yerini kaybetmez, çok pozisyonlu oyuncu kaydırılır', () => {
    expect([...lineup([pl(1, 'X', 'G-F'), pl(2, 'X', 'G'), pl(3, 'X', 'G')], ['G', 'F'])].sort()).toEqual([1, 2])
  })
  it('haftalık plan: boş yer, yedekte kalan ve toplam maç', () => {
    const roster = [pl(1, 'LAL', 'G', 3), pl(2, 'BOS', 'G', 1), pl(3, 'NYK', 'C', 2)]
    const w = weekPlan(roster, byTeam(GAMES), WEEK, ['G', 'C'], MON)
    expect(w.days[0].empty).toBe(0)                                  // pzt: LAL + NYK
    expect(w.days[1].benched.map((p) => p.PLAYER_ID)).toEqual([2])  // sal: iki G, tek G yeri
    expect(w.days[1].empty).toBe(1)
    expect([w.total, w.usable]).toEqual([6, 4])
  })
  it('aktif kadro yeri aşılmaz: IL\'den dönen oyuncu fazladan maç eklemez, en düşük Z\'li dizilmez', () => {
    // 2 aktif yer: sakat yıldız (1) salı maçından sonra döner, o güne kadar 2 ve 3 oynar
    const roster = [pl(1, 'LAL', 'G', 5, { INJ_STATUS: 'Out', INJ_GAMES_LEFT: 2 }), pl(2, 'LAL', 'G', 3), pl(3, 'LAL', 'G', 1)]
    const slots = ['G', 'UTIL', 'UTIL']
    const ids = (limit?: number) => weekPlan(roster, byTeam(GAMES), WEEK, slots, MON, undefined, undefined, limit).days.slice(0, 3).map((d) => [...d.starters].sort())
    expect(ids()).toEqual([[2, 3], [2, 3], [1, 2, 3]])
    expect(ids(2)).toEqual([[2, 3], [2, 3], [1, 2]])
    // IL'de duran Day-To-Day oyuncu da yer sayısını artırmaz; sezonu kapatan kimsenin yerini almaz
    const with4 = (st: string) => weekPlan([pl(4, 'LAL', 'G', 9, { INJ_STATUS: st }), ...roster.slice(1)], byTeam(GAMES), WEEK, slots, MON, undefined, undefined, 2)
    expect([...with4('Day-To-Day').days[0].starters].sort()).toEqual([2, 4])
    expect([...with4('Out For Season').days[0].starters].sort()).toEqual([2, 3])
  })
  it('kalan maç: Out olanlar sayılmaz, oynanmış gün düşer', () => {
    const roster = [pl(1, 'LAL', 'G', 5, { INJ_STATUS: 'Out', INJ_GAMES_LEFT: 1 }), pl(2, 'LAL', 'G', 3), pl(3, 'BOS', 'G', 1, { INJ_STATUS: 'Day-To-Day' })]
    const left = (now: Date) => healthyGamesLeft(roster, byTeam(GAMES), WEEK, ['G', 'UTIL', 'UTIL'], now)
    expect(left(MON)).toBe(5)
    expect(left(new Date('2026-12-22T15:00:00Z'))).toBe(4)
  })
})
