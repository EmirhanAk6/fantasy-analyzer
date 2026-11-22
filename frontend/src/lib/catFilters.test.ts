import { describe, expect, it } from 'vitest'

import type { Player } from '../api/types'
import {
  activeConditions, addCondition, conditionLabel, normalizeConditions, passesCatFilters, removeCondition, type CatCondition,
} from './catFilters'

const p = (over: Partial<Player> = {}) =>
  ({ PTS: 15, BLK: 1.6, AST: 4, TOV: 2.5, FG_PCT: 0.5, BLK_L15: 0.8, AST_L15: 6, ...over }) as unknown as Player
const ge = (cat: CatCondition['cat'], value: number): CatCondition => ({ cat, op: '>=', value })
const le = (cat: CatCondition['cat'], value: number): CatCondition => ({ cat, op: '<=', value })

describe('kategori eşik filtresi (maç başı ortalama)', () => {
  it('en az (≥) koşulları, hepsi sağlanmalı', () => {
    expect(passesCatFilters(p(), [ge('BLK', 1.5)], 'avg')).toBe(true)
    expect(passesCatFilters(p(), [ge('BLK', 1.5), ge('AST', 5)], 'avg')).toBe(false)
    expect(passesCatFilters(p(), [], 'avg')).toBe(true)
  })
  it('en fazla (≤) koşulları, her kategoride', () => {
    expect(passesCatFilters(p(), [le('AST', 4)], 'avg')).toBe(true)
    expect(passesCatFilters(p(), [le('AST', 3)], 'avg')).toBe(false)
    expect(passesCatFilters(p(), [le('TOV', 2)], 'avg')).toBe(false)
    expect(passesCatFilters(p(), [ge('TOV', 2)], 'avg')).toBe(true)
  })
  it('aralık: aynı kategoride ≥ ve ≤ birlikte', () => {
    expect(passesCatFilters(p(), [ge('PTS', 10), le('PTS', 20)], 'avg')).toBe(true)
    expect(passesCatFilters(p({ PTS: 25 }), [ge('PTS', 10), le('PTS', 20)], 'avg')).toBe(false)
  })
  it('yüzdeler 0-100 biriminde', () => {
    expect(passesCatFilters(p(), [ge('FG_PCT', 48)], 'avg')).toBe(true)
    expect(passesCatFilters(p(), [le('FG_PCT', 45)], 'avg')).toBe(false)
  })
  it('Son 15 Gün görünümünde son 15 günün ortalaması, toplam/ROS görünümünde sezon ortalaması', () => {
    expect(passesCatFilters(p(), [ge('BLK', 1.5)], 'l15')).toBe(false)
    expect(passesCatFilters(p(), [ge('AST', 5)], 'l15')).toBe(true)
    expect(passesCatFilters(p(), [ge('BLK', 1.5)], 'ros')).toBe(true)
  })
  it('ligde olmayan kategori yok sayılır, sıra ligin sırası', () => {
    expect(activeConditions([ge('DD2', 1), ge('AST', 0), le('BLK', 1)], ['BLK', 'AST'])).toEqual([le('BLK', 1), ge('AST', 0)])
  })
  it('ekle: aynı kategori + yön değiştirilir, ters yön eklenir; kaldır', () => {
    expect(addCondition([ge('BLK', 1)], ge('BLK', 2))).toEqual([ge('BLK', 2)])
    expect(addCondition([ge('BLK', 1)], le('BLK', 2))).toEqual([ge('BLK', 1), le('BLK', 2)])
    expect(addCondition([], ge('BLK', NaN))).toEqual([])
    expect(removeCondition([ge('BLK', 1), le('BLK', 2)], ge('BLK', 1))).toEqual([le('BLK', 2)])
  })
  it('eski kayıt ({kategori: eşik}) varsayılan yönle taşınır, bozuk kayıt atlanır', () => {
    expect(normalizeConditions({ BLK: 1.5, TOV: 2 })).toEqual([ge('BLK', 1.5), le('TOV', 2)])
    expect(normalizeConditions([ge('BLK', 1), { cat: 'AST', op: 'x', value: 1 }])).toEqual([ge('BLK', 1)])
    expect(normalizeConditions(null)).toEqual([])
  })
  it('etiket', () => {
    expect(conditionLabel('FG%', ge('FG_PCT', 48))).toBe('FG% ≥ 48%')
    expect(conditionLabel('AST', le('AST', 3))).toBe('AST ≤ 3')
  })
})
