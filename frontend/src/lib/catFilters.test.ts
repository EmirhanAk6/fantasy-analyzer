import { describe, expect, it } from 'vitest'

import type { Player } from '../api/types'
import { activeCatFilters, passesCatFilters, setCatFilter } from './catFilters'

const p = (over: Partial<Player> = {}) => ({ BLK_Z: 1.2, AST_Z: 0.4, BLK_Z_L15: 0.2, AST_Z_L15: 1, ...over }) as unknown as Player

describe('kategori eşik filtresi', () => {
  it('tüm koşullar sağlanmalı', () => {
    expect(passesCatFilters(p(), [['BLK', 1]], 'avg')).toBe(true)
    expect(passesCatFilters(p(), [['BLK', 1], ['AST', 0.5]], 'avg')).toBe(false)
    expect(passesCatFilters(p(), [], 'avg')).toBe(true)
  })
  it('Son 15 Gün görünümünde form Z kullanılır', () => {
    expect(passesCatFilters(p(), [['BLK', 1]], 'l15')).toBe(false)
    expect(passesCatFilters(p(), [['AST', 0.5]], 'l15')).toBe(true)
  })
  it('ligde olmayan kategori yok sayılır, sıra ligin sırası', () => {
    expect(activeCatFilters({ DD2: 1, AST: 0, BLK: 1 }, ['BLK', 'AST'])).toEqual([['BLK', 1], ['AST', 0]])
  })
  it('ekle / kaldır', () => {
    expect(setCatFilter({}, 'BLK', 1)).toEqual({ BLK: 1 })
    expect(setCatFilter({ BLK: 1, AST: 0 }, 'BLK', null)).toEqual({ AST: 0 })
  })
})
