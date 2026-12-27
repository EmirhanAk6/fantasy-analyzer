// Oynanan maçlar (GET /games): günün satırları, süzme/sıralama ve takvimde oyuncunun o günkü maçı (saf fonksiyonlar).
import type { BoxDay, BoxGame, BoxPlayer, Cat, GameLog, Player } from '../api/types'
import { gameValue, seasonAverages } from './games'
import { FREE_AGENT, lowerIsBetter, RATIO } from './stats'
import { addDays } from './schedule'

export interface BoxRow {
  id: number
  name: string
  /** NBA takımı (o maçta oynadığı) */
  team: string
  /** Fantazi takımı; serbestse '' */
  owner: string
  /** Oyuncu tablosundaki kaydı (yoksa ortalama ve renk yok) */
  player?: Player
  avg: Partial<Record<Cat, number | null>>
  log: GameLog
}

function toLog(date: string, g: BoxGame, p: BoxPlayer): GameLog {
  const won = p.home === g.home_score > g.away_score
  return { ...p, date, opp: p.home ? g.away : g.home, wl: won ? 'W' : 'L' }
}

/** Maçın oyuncuları (API sırası: süre). */
export function gameRows(date: string, g: BoxGame, byId: Map<number, Player>, cats: Cat[]): BoxRow[] {
  return g.players.map((p) => {
    const player = byId.get(p.id)
    const owner = player?.FANTASY_TEAM ?? ''
    return {
      id: p.id, name: p.name, team: p.home ? g.home : g.away, owner: owner === FREE_AGENT ? '' : owner,
      player, avg: player ? seasonAverages(player, cats) : {}, log: toLog(date, g, p),
    }
  })
}

export type OwnerFilter = 'all' | 'mine' | 'league' | 'free'

export function filterRows(rows: BoxRow[], filter: OwnerFilter, team: string): BoxRow[] {
  if (filter === 'mine') return rows.filter((r) => !!team && r.owner === team)
  if (filter === 'league') return rows.filter((r) => !!r.owner)
  if (filter === 'free') return rows.filter((r) => !r.owner)
  return rows
}

/** Kategoriye göre en iyiden kötüye. Oranlarda hacim de sayılır (pay − payda × günün oranı): 1/1 atan 12/18'in önüne geçmez.
 *  Eşitlikte sayı, sonra süre. */
export function sortRows(rows: BoxRow[], cat: Cat): BoxRow[] {
  const ratio = RATIO[cat]
  const num = (r: BoxRow, k: string) => Number((r.log as unknown as Record<string, number | null>)[k] ?? 0)
  let value: (r: BoxRow) => number
  if (ratio) {
    const att = rows.reduce((s, r) => s + num(r, ratio[1]), 0)
    const mean = att > 0 ? rows.reduce((s, r) => s + num(r, ratio[0]), 0) / att : 0
    value = (r) => num(r, ratio[0]) - num(r, ratio[1]) * mean
  } else {
    const sign = lowerIsBetter(cat) ? -1 : 1
    value = (r) => sign * (gameValue(r.log, cat) ?? 0)
  }
  return [...rows].sort((a, b) => value(b) - value(a) || num(b, 'PTS') - num(a, 'PTS') || num(b, 'MIN') - num(a, 'MIN'))
}

/** "DEN vs OKC" (ev) / "OKC @DEN" (deplasman). */
export const matchText = (team: string, g: GameLog) => `${team} ${g.home ? 'vs ' : '@'}${g.opp}`

/** Gün şeridi: `end` günüyle biten 7 gün. */
export const dayStrip = (end: string): string[] => Array.from({ length: 7 }, (_, i) => addDays(end, i - 6))

/** Şerit kaydırma: 7 gün geri/ileri; son maç gününü geçmez. */
export function shiftStrip(end: string, weeks: number, last: string): string {
  const next = addDays(end, 7 * weeks)
  return next > last ? last : next
}

/** Takvim hücresi: oyuncunun o gün oynadığı maç; takımı oynayıp kendisi çıkmadıysa 'dnp'; maç kaydı henüz yoksa undefined. */
export function playedOn(day: BoxDay | undefined, playerId: number, team: string): GameLog | 'dnp' | undefined {
  if (!day) return undefined
  for (const g of day.games) {
    const p = g.players.find((x) => x.id === playerId)
    if (p) return toLog(day.date, g, p)
  }
  return day.games.some((g) => g.home === team || g.away === team) ? 'dnp' : undefined
}
