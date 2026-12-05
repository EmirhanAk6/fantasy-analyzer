import { describe, expect, it } from 'vitest'

import { rankHeat, rankMoveHeat, stripValue } from './strip'

describe('ısı şeridi', () => {
  it('kısa değer', () => {
    expect(stripValue(0.4734, 'FG_PCT')).toBe('47%')
    expect(stripValue('47.8%')).toBe('48%')
    expect(stripValue(1047.4)).toBe('1047')
    expect(stripValue(12.36)).toBe('12.4')
    expect(stripValue(3)).toBe('3')
    expect(stripValue('500')).toBe('500')
    expect(stripValue('3.142')).toBe('3.1')
    expect(stripValue(null)).toBe('-')
    expect(stripValue('—')).toBe('—')
  })

  it('sıradan ton', () => {
    expect(rankHeat(1, 12)).toBe('fp-heat-p2')
    expect(rankHeat(4, 12)).toBe('fp-heat-p1')
    expect(rankHeat(6, 12)).toBe('')
    expect(rankHeat(10, 12)).toBe('fp-heat-n1')
    expect(rankHeat(12, 12)).toBe('fp-heat-n2')
  })
})

describe('sıra değişimi tonu', () => {
  it('yükseliş yeşil, düşüş kırmızı, aynı sıra renksiz', () => {
    expect(rankMoveHeat(8, 5)).toBe('fp-heat-p2')
    expect(rankMoveHeat(4, 3)).toBe('fp-heat-p1')
    expect(rankMoveHeat(3, 3)).toBe('')
    expect(rankMoveHeat(3, 4)).toBe('fp-heat-n1')
    expect(rankMoveHeat(2, 6)).toBe('fp-heat-n2')
  })
})
