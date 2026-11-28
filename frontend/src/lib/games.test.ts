import { describe, expect, it } from 'vitest'

import type { GameLog } from '../api/types'
import { gameHeat, gameLabel, gameValue } from './games'

const g = (over: Partial<GameLog> = {}): GameLog => ({
  date: '2026-11-25', opp: 'BOS', home: false, wl: 'W', MIN: 34,
  PTS: 28, REB: 2, AST: 12, STL: 1, BLK: 0, FG3M: 4, FGM: 9, FGA: 21, FTM: 6, FTA: 6, TOV: 5, ...over,
})

describe('maç kayıtları', () => {
  it('oynamadığı maç renklenmez', () => {
    expect(gameHeat('PTS', g({ dnp: true, PTS: 0 }), 25)).toBe('fp-heat')
  })
  it('değer: sayaç ve maçın yüzdesi', () => {
    expect(gameValue(g(), 'PTS')).toBe(28)
    expect(gameValue(g(), 'FG_PCT')).toBeCloseTo(9 / 21)
    expect(gameValue(g({ FTA: 0, FTM: 0 }), 'FT_PCT')).toBeNull()
  })

  it('ortalamaya göre ısı tonu', () => {
    expect(gameHeat('PTS', g({ PTS: 37 }), 24)).toBe('fp-heat fp-heat-p2')   // +13, ölçek 6
    expect(gameHeat('PTS', g({ PTS: 30 }), 24)).toBe('fp-heat fp-heat-p1')
    expect(gameHeat('PTS', g({ PTS: 25 }), 24)).toBe('fp-heat')
    expect(gameHeat('PTS', g({ PTS: 12 }), 24)).toBe('fp-heat fp-heat-n2')
    expect(gameHeat('BLK', g({ BLK: 1 }), 0.2)).toBe('fp-heat fp-heat-p1')   // küçük ortalamada ölçek en az 0.75
    expect(gameHeat('TOV', g({ TOV: 7 }), 3)).toBe('fp-heat fp-heat-n2')     // çok top kaybı kötü
    expect(gameHeat('TOV', g({ TOV: 2 }), 3)).toBe('fp-heat fp-heat-p1')
    expect(gameHeat('FG_PCT', g({ FGM: 12, FGA: 20 }), 0.45)).toBe('fp-heat fp-heat-p2')  // %60
    expect(gameHeat('FT_PCT', g({ FTM: 0, FTA: 2 }), 0.8)).toBe('fp-heat')    // 2 deneme: renklenmez
    expect(gameHeat('PTS', g(), null)).toBe('fp-heat')
  })

  it('tarih ve rakip', () => {
    expect(gameLabel(g())).toEqual({ day: '25.11', opp: '@BOS' })
    expect(gameLabel(g({ home: true, opp: 'NYK' })).opp).toBe('NYK')
  })
})
