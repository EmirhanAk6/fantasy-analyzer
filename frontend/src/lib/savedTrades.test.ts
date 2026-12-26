import { describe, expect, it } from 'vitest'

import type { Player } from '../api/types'
import { addSaved, makeSavedTrade, movedPlayers, removeSaved } from './savedTrades'

const pl = (id: number, team: string) => ({ PLAYER_ID: id, PLAYER_NAME: `P${id}`, FANTASY_TEAM: team }) as Player
const a1 = pl(1, 'A'), a2 = pl(2, 'A'), b3 = pl(3, 'B'), b4 = pl(4, 'B')

describe('kayıtlı takaslar', () => {
  it('seçim sırası anahtarı değiştirmez, gidilen takım değiştirir', () => {
    const t = makeSavedTrade([a1, a2], [b3, b4], 'B', 'A')
    expect(makeSavedTrade([a2, a1], [b4, b3], 'B', 'A').key).toBe(t.key)
    expect(makeSavedTrade([a1, a2], [b3, b4], 'B', 'A', { 3: 'C' }).key).not.toBe(t.key)
    expect(t.giveTo).toEqual({ 3: 'A', 4: 'A' })
  })
  it('en yeni başta, aynı takas bir kez, ligler ayrı', () => {
    const x = makeSavedTrade([a1], [b3], 'B', 'A'), y = makeSavedTrade([a2], [b4], 'B', 'A')
    const all = addSaved(addSaved(addSaved(addSaved({}, 'L1', x), 'L1', y), 'L1', x), 'L2', x)
    expect(all.L1.map((t) => t.key)).toEqual([y.key, x.key])
    const after = removeSaved(all, 'L1', x.key)
    expect(after.L1.map((t) => t.key)).toEqual([y.key])
    expect(after.L2).toHaveLength(1)
  })
  it('takımı değişen ve listeden düşen oyuncu bildirilir', () => {
    const t = makeSavedTrade([a1, a2], [b3], 'B', 'A')
    expect(movedPlayers(t, new Map([a1, a2, b3].map((p) => [p.PLAYER_ID, p])))).toEqual([])
    expect(movedPlayers(t, new Map([[1, pl(1, 'C')], [2, a2]]))).toEqual(['P1', 'P3'])
  })
})
