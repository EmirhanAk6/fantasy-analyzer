import { useMemo } from 'react'

import { useSchedule } from '../api/hooks'
import type { Cat, MatchupList, Player } from '../api/types'
import { useAppState } from '../state'
import { weekData } from './matchups'
import { catOf, duel, projectTeam, type DuelProjection, type TeamProjection } from './projection'
import { startingSlots } from './positions'
import { byTeam, healthyGamesLeft, todayEt, weekDays } from './schedule'

export interface WeekProjection {
  teams: Map<string, TeamProjection>
  /** Takım → şu an Out olanlar dönmezse kalan maç */
  healthy: Map<string, number>
  duel: (aKey: string, bKey: string) => DuelProjection | null
}

/** İçinde bulunulan haftanın tahmini. Geçmiş haftada, takvim ya da kadro yokken null. */
export function useWeekProjection(data: MatchupList | undefined, players: Player[], enabled: boolean): WeekProjection | null {
  const { rosterSlots } = useAppState()
  const schedule = useSchedule(enabled)
  return useMemo(() => {
    if (!enabled || !data?.items.length || !schedule.data || !players.length) return null
    const now = new Date()
    const { cats, teams } = weekData(data.items)
    const sched = byTeam(schedule.data.games), days = weekDays(todayEt(now)), slots = startingSlots(rosterSlots)
    const map = new Map<string, TeamProjection>(), healthy = new Map<string, number>()
    const catIds = cats.map(catOf).filter((c): c is Cat => !!c)
    for (const t of teams) {
      const roster = players.filter((p) => p.FANTASY_TEAM === t.name)
      if (!roster.length) continue
      map.set(t.team_key, projectTeam(t, roster, sched, days, slots, now, cats, undefined, rosterSlots?.active))
      healthy.set(t.team_key, healthyGamesLeft(roster, sched, days, slots, now, catIds, rosterSlots?.active))
    }
    if (!map.size) return null
    return {
      teams: map,
      healthy,
      duel: (a, b) => {
        const x = map.get(a), y = map.get(b)
        return x && y ? duel(x, y) : null
      },
    }
  }, [enabled, data, schedule.data, players, rosterSlots])
}
