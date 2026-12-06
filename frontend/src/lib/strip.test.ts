import { describe, expect, it } from 'vitest'

import { rankHeat, scoreHeat, stripValue } from './strip'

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

describe('kategori puanı tonu', () => {
  it('büyük artış koyu yeşil, küçük değişim renksiz, düşüş kırmızı', () => {
    expect(scoreHeat(0.8)).toBe('fp-heat-p2')
    expect(scoreHeat(0.2)).toBe('fp-heat-p1')
    expect(scoreHeat(0.01)).toBe('')
    expect(scoreHeat(-0.2)).toBe('fp-heat-n1')
    expect(scoreHeat(-0.9)).toBe('fp-heat-n2')
  })
})
