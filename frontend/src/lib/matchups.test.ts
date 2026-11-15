import { describe, expect, it } from 'vitest'

import type { Matchup } from '../api/types'
import { categoryRank, headToHead, numVal, powerRanking, weekData } from './matchups'

const team = (key: string, pts: string, to: string) => ({ team_key: key, name: `T${key}`, stats: { PTS: pts, TO: to }, wins: 0, ties: 0 })
const matchups: Matchup[] = [
  { week: '4', status: null, categories: [{ name: 'PTS', display_only: false, winner: null }, { name: 'TO', display_only: false, winner: null }, { name: 'FGM/A', display_only: true, winner: null }],
    teams: [team('1', '500', '20'), team('2', '400', '30')] },
  { week: '4', status: null, categories: [], teams: [team('3', '450', '10'), team('4', '-', '25')] },
]

describe('matchups', () => {
  it('numVal', () => {
    expect(numVal('1,234')).toBe(1234)
    expect(numVal('-')).toBeNull()
    expect(numVal(null)).toBeNull()
  })

  it('weekData sadece skora sayılan kategorileri ve gerçek rakipleri verir', () => {
    const { cats, teams } = weekData(matchups)
    expect(cats).toEqual(['PTS', 'TO'])
    expect(teams.find((t) => t.team_key === '1')!.opp).toBe('2')
  })

  it('headToHead: TO düşük olan kazanır, eksik değer sayılmaz', () => {
    const { cats, teams } = weekData(matchups)
    const [t1, t2, , t4] = teams
    expect(headToHead(t1, t2, cats)).toMatchObject({ w: 2, l: 0, t: 0 })
    expect(headToHead(t1, t4, cats)).toMatchObject({ w: 1, l: 0, t: 0, res: { PTS: null, TO: 'W' } })
  })

  it('powerRanking ve categoryRank', () => {
    const { cats, teams } = weekData(matchups)
    expect(powerRanking(teams, cats)[0].team.team_key).toBe('1')
    expect(categoryRank(teams[2], teams, 'TO')).toBe('#1')
    expect(categoryRank(teams[3], teams, 'PTS')).toBe('-')
  })
})
