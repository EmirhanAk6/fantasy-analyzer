import { describe, expect, it } from 'vitest'

import type { MatchupTeam, Player, ScheduleGame } from '../api/types'
import { suggestPickups, type PickupOptions } from './pickups'
import { byTeam, weekDays } from './schedule'

const pl = (id: number, owner: string, nba: string, blk: number, z = 0, over: Partial<Player> = {}): Player => ({
  PLAYER_ID: id, PLAYER_NAME: `P${id}`, TEAM_ABBREVIATION: nba, FANTASY_TEAM: owner, POSITION: 'C', TOTAL_Z: z, GP: 20, GP_L15: 5, GP_ROS: 50,
  GP_REMAINING: 50, GP_MISSED_INJ: 0, INJ_STATUS: '', INJ_TYPE: null, INJ_RETURN: null, INJ_NOTE: null, AV_OTHER: 1, AV_B2B: 1,
  BLK: blk, BLK_ROS: blk * 50, BLK_Z: z, PTS: 10, PTS_ROS: 500, PTS_Z: 0, ...over,
})
const GAMES: ScheduleGame[] = [
  ['2026-12-25', 'LAL', 'BOS', '2026-12-26T00:00:00Z'], ['2026-12-26', 'LAL', 'NYK', '2026-12-27T00:00:00Z'],
  ['2026-12-27', 'LAL', 'BOS', '2026-12-28T00:00:00Z'], ['2026-12-26', 'MIA', 'CHI', '2026-12-27T00:00:00Z'],
]
const side = (key: string, name: string, blk: string): MatchupTeam => ({ team_key: key, name, stats: { BLK: blk, PTS: '300' }, wins: 0, ties: 0 })
const base = (players: Player[], over: Partial<PickupOptions> = {}): PickupOptions => ({
  players, team: 'A', catNames: ['PTS', 'BLK'], cats: ['PTS', 'BLK'], sched: byTeam(GAMES), days: weekDays('2026-12-24'), slots: ['C', 'C'],
  now: new Date('2026-12-25T10:00:00Z'), me: side('1', 'A', '10'), opp: side('2', 'B', '12'), weights: {}, ...over,
})
const idle = pl(1, 'A', 'DEN', 1), rival = pl(3, 'B', 'CHI', 1)

describe('serbest oyuncu önerisi', () => {
  it('maçı olmayan oyuncunun yerine maçı olan blokçu; kazanılan kategori ve maç farkı', () => {
    const [s] = suggestPickups(base([idle, rival, pl(10, 'Free Agent', 'LAL', 3), pl(11, 'Free Agent', 'MIA', 1)]))
    expect([s.add.PLAYER_ID, s.drop!.PLAYER_ID, s.games]).toEqual([10, 1, 2])  // bugünkü maç sayılmaz
    expect(s.cats.some((c) => c.cat === 'BLK' && c.after > c.before)).toBe(true)
    expect(s.winAfter).toBeGreaterThan(s.winBefore)
  })
  it('bugün eklenen oyuncunun bugünkü maçı sayılmaz', () => {
    // ABD saatiyle 25 Aralık: LAL'in 25'indeki maçı kaçar, 26 ve 27 kalır
    const [s] = suggestPickups(base([idle, rival, pl(10, 'Free Agent', 'LAL', 3)], { now: new Date('2026-12-25T15:00:00Z') }))
    expect(s.addGames).toBe(2)
  })
  it('uzun vadede çok daha değerli oyuncu ve dokunulmaz bırakılmaz', () => {
    const fa = pl(10, 'Free Agent', 'LAL', 3)
    expect(suggestPickups(base([pl(1, 'A', 'DEN', 1, 5), rival, fa]))).toEqual([])
    expect(suggestPickups(base([idle, rival, fa], { untouchable: [1] }))).toEqual([])
  })
  it('kadroda boş yer varsa kimse bırakılmaz', () => {
    const [s] = suggestPickups(base([idle, rival, pl(10, 'Free Agent', 'LAL', 3)], { rosterSize: 13 }))
    expect(s.drop).toBeNull()
  })
  it('punt edilen kategorinin kazancı sayılmaz', () => {
    const fa = pl(10, 'Free Agent', 'LAL', 3, 0, { PTS: 0, PTS_ROS: 0 })
    expect(suggestPickups(base([idle, rival, fa], { weights: { BLK: 0 } }))).toEqual([])
  })
  it('gelecek hafta: rakip ligin ortalama takımı', () => {
    const next: ScheduleGame[] = GAMES.map(([d, h, a, s]) => [d.replace('-12-2', '-01-0').replace('2026', '2027'), h, a, s.replace('2026-12-2', '2027-01-0')])
    const r = suggestPickups(base([idle, rival, pl(10, 'Free Agent', 'LAL', 3)], {
      me: undefined, opp: undefined, sched: byTeam(next), days: weekDays('2027-01-05'), now: new Date('2026-12-30T10:00:00Z') }))
    expect(r[0]?.add.PLAYER_ID).toBe(10)
  })
})
