import { describe, expect, it } from 'vitest'

import type { Player } from '../api/types'
import { currentZ, fantasyTeams, fmtVal, formTrend, statVal, teamRoster, tradeCategories, zColor } from './stats'

const player = (over: Partial<Player> = {}): Player => ({
  PLAYER_ID: 1, PLAYER_NAME: 'Test', TEAM_ABBREVIATION: 'TST', FANTASY_TEAM: 'Free Agent',POSITION: 'G', TOTAL_Z: 0,
  GP: 10, GP_L15: 5, GP_ROS: 60, GP_REMAINING: 70, GP_MISSED_INJ: 0,
  INJ_STATUS: '', INJ_TYPE: null, INJ_RETURN: null, INJ_NOTE: null,
  PTS: 20, PTS_L15: 25, PTS_TOT: 200, PTS_ROS: 1200,
  PTS_Z: 1, REB_Z: 0.5, AST_Z: 0, STL_Z: 0, BLK_Z: 0, FG3M_Z: 0, FG_PCT_Z: 0, FT_PCT_Z: 0, TOV_Z: -0.5,
  PTS_Z_L15: 2, REB_Z_L15: 0.5, AST_Z_L15: 0, STL_Z_L15: 0, BLK_Z_L15: 0, FG3M_Z_L15: 0, FG_PCT_Z_L15: 0, FT_PCT_Z_L15: 0, TOV_Z_L15: -0.5,
  FGM: 8, FGA: 16, FTM: 4, FTA: 5,
  ...over,
})

describe('stats', () => {
  it('statVal görünüme göre doğru sütunu okur', () => {
    const p = player()
    expect(statVal(p, 'PTS', 'avg')).toBe(20)
    expect(statVal(p, 'PTS', 'l15')).toBe(25)
    expect(statVal(p, 'PTS', 'tot')).toBe(200)
    expect(statVal(p, 'PTS', 'ros')).toBe(1200)
    expect(statVal(p, 'YOK', 'avg')).toBe(0)
  })

  it('currentZ punt kategorilerini dışarıda bırakır', () => {
    const p = player()
    expect(currentZ(p, [], 'avg')).toBe(1)
    expect(currentZ(p, ['PTS'], 'avg')).toBe(0)
    expect(currentZ(p, [], 'l15')).toBe(2)
  })

  it('formTrend son 15 günde maç yoksa null', () => {
    expect(formTrend(player({ GP_L15: 0 }), [])).toBeNull()
    expect(formTrend(player(), [])).toBeCloseTo(1)
  })

  it('fmtVal maç başında ondalık, toplamda tam sayı', () => {
    expect(fmtVal(12.345, 'avg')).toBe('12.3')
    expect(fmtVal(12.6, 'tot')).toBe('13')
  })

  it('zColor eşikleri', () => {
    expect(zColor(2).color).toBe('#28a745')
    expect(zColor(0).color).toBe('#ffffff')
    expect(zColor(-2).fontWeight).toBe(700)
  })

  it('takas: TOV azalması iyi, yüzdeler isabet/denemeden', () => {
    const a = [player({ TOV: 1, FGM: 10, FGA: 20 })]
    const b = [player({ TOV: 3, FGM: 5, FGA: 20 })]
    const rows = tradeCategories(a, b, 'avg')
    expect(rows.find((r) => r.label === 'TOV')!.good).toBe(true)
    const fg = rows.find((r) => r.label === 'FG%')!
    expect(fg.a).toBe('50.0%')
    expect(fg.diff).toBe('+25.0 puan')
    expect(rows.find((r) => r.label === 'PTS')!.good).toBeNull()
  })

  it('fantasyTeams Free Agent hariç takımları tekil ve sıralı döner', () => {
    const ps = [player({ FANTASY_TEAM: 'Zeta' }), player({ FANTASY_TEAM: 'Alfa' }), player({ FANTASY_TEAM: 'Zeta' }), player()]
    expect(fantasyTeams(ps)).toEqual(['Alfa', 'Zeta'])
  })

  it('teamRoster takımın oyuncularını Z-skora göre sıralar', () => {
    const ps = [
      player({ PLAYER_ID: 1, FANTASY_TEAM: 'Alfa', PTS_Z: 0.5 }),
      player({ PLAYER_ID: 2, FANTASY_TEAM: 'Beta', PTS_Z: 5 }),
      player({ PLAYER_ID: 3, FANTASY_TEAM: 'Alfa', PTS_Z: 2 }),
    ]
    expect(teamRoster(ps, 'Alfa', [], 'avg').map((p) => p.PLAYER_ID)).toEqual([3, 1])
    expect(teamRoster(ps, '', [], 'avg')).toEqual([])
  })
})
