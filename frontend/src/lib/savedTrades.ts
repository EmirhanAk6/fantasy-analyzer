// Takas Analizi'nde kaydedilen takaslar (tarayıcıda, lig başına).
import type { Player } from '../api/types'
import { giveTarget } from './stats'

/** Kayıt anındaki oyuncu: listeden düşse de adı, takımı değişse de eski takımı bilinir */
export interface SavedPlayer { id: number; name: string; team: string }
export interface SavedTrade {
  key: string
  receive: SavedPlayer[]
  give: SavedPlayer[]
  /** Verilen oyuncu → gideceği takım */
  giveTo: Record<number, string>
  myTeam: string
  otherTeam: string
}
/** Lig → kayıtlar, en yeni başta */
export type SavedTrades = Record<string, SavedTrade[]>

const saved = (p: Player): SavedPlayer => ({ id: p.PLAYER_ID, name: p.PLAYER_NAME, team: p.FANTASY_TEAM })

/** Seçili takastan kayıt. Aynı oyuncular aynı takımlara gidiyorsa anahtar aynıdır (seçim sırası önemsiz). */
export function makeSavedTrade(
  receive: Player[], give: Player[], myTeam: string, otherTeam: string, giveTo: Record<number, string> = {},
): SavedTrade {
  const dest = Object.fromEntries(give.map((p) => [p.PLAYER_ID, giveTarget(p.PLAYER_ID, otherTeam, giveTo)]))
  const got = receive.map((p) => p.PLAYER_ID).sort((a, b) => a - b)
  const gave = give.map((p) => p.PLAYER_ID).sort((a, b) => a - b).map((id) => `${id}>${dest[id]}`)
  return { key: `${got.join()}|${gave.join()}`, receive: receive.map(saved), give: give.map(saved), giveTo: dest, myTeam, otherTeam }
}

/** Başa ekler; aynı takas kayıtlıysa değiştirmez. */
export function addSaved(all: SavedTrades, leagueId: string, trade: SavedTrade): SavedTrades {
  const list = all[leagueId] ?? []
  return list.some((t) => t.key === trade.key) ? all : { ...all, [leagueId]: [trade, ...list] }
}

export function removeSaved(all: SavedTrades, leagueId: string, key: string): SavedTrades {
  return { ...all, [leagueId]: (all[leagueId] ?? []).filter((t) => t.key !== key) }
}

/** Kayıttan sonra takımı değişen ya da listeden düşen oyuncuların adları */
export function movedPlayers(trade: SavedTrade, byId: Map<number, Player>): string[] {
  return [...trade.receive, ...trade.give].filter((s) => byId.get(s.id)?.FANTASY_TEAM !== s.team).map((s) => s.name)
}
