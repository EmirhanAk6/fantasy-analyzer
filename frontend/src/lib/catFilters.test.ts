import { describe, expect, it } from 'vitest'

import type { Player } from '../api/types'
import { activeCatFilters, filterLabel, passesCatFilters, setCatFilter } from './catFilters'

const p = (over: Partial<Player> = {}) =>
  ({ BLK: 1.6, AST: 4, TOV: 2.5, FG_PCT: 0.5, BLK_L15: 0.8, AST_L15: 6, ...over }) as unknown as Player

describe('kategori eşik filtresi (maç başı ortalama)', () => {
  it('tüm koşullar sağlanmalı', () => {
    expect(passesCatFilters(p(), [['BLK', 1.5]], 'avg')).toBe(true)
    expect(passesCatFilters(p(), [['BLK', 1.5], ['AST', 5]], 'avg')).toBe(false)
    expect(passesCatFilters(p(), [], 'avg')).toBe(true)
  })
  it('yüzdeler 0-100 biriminde', () => {
    expect(passesCatFilters(p(), [['FG_PCT', 48]], 'avg')).toBe(true)
    expect(passesCatFilters(p(), [['FG_PCT', 52]], 'avg')).toBe(false)
  })
  it('TOV üst sınırdır', () => {
    expect(passesCatFilters(p(), [['TOV', 3]], 'avg')).toBe(true)
    expect(passesCatFilters(p(), [['TOV', 2]], 'avg')).toBe(false)
  })
  it('Son 15 Gün görünümünde son 15 günün ortalaması, toplam/ROS görünümünde sezon ortalaması', () => {
    expect(passesCatFilters(p(), [['BLK', 1.5]], 'l15')).toBe(false)
    expect(passesCatFilters(p(), [['AST', 5]], 'l15')).toBe(true)
    expect(passesCatFilters(p(), [['BLK', 1.5]], 'ros')).toBe(true)
  })
  it('ligde olmayan kategori yok sayılır, sıra ligin sırası', () => {
    expect(activeCatFilters({ DD2: 1, AST: 0, BLK: 1 }, ['BLK', 'AST'])).toEqual([['BLK', 1], ['AST', 0]])
  })
  it('ekle / kaldır / etiket', () => {
    expect(setCatFilter({}, 'BLK', 1)).toEqual({ BLK: 1 })
    expect(setCatFilter({ BLK: 1, AST: 0 }, 'BLK', null)).toEqual({ AST: 0 })
    expect(setCatFilter({}, 'BLK', NaN)).toEqual({})
    expect(filterLabel('FG%', 'FG_PCT', 48)).toBe('FG% ≥ 48%')
    expect(filterLabel('TOV', 'TOV', 2)).toBe('TOV ≤ 2')
  })
})
