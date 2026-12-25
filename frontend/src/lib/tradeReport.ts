// Takas karnesi: iki tarafın aldığı oyuncuların takastan sonraki toplamları (saf fonksiyonlar).
import type { Cat, TradeItem, TradedPlayer } from '../api/types'
import { isPct, lowerIsBetter, orderCats, RATIO } from './stats'

/** Maç kaydından hesaplanabilen sütunlar (DD, OREB, 3PT% yok) */
const COLS = ['PTS', 'REB', 'AST', 'STL', 'BLK', 'FG3M', 'FGM', 'FGA', 'FTM', 'FTA', 'TOV']
/** İki tarafın toplamı bundan az maçsa karar için erken */
export const MIN_GAMES = 5

export interface ReportRow { cat: Cat; a: number | null; b: number | null; winner: 'a' | 'b' | null }
export interface TradeVerdict {
  /** a: A takımının aldıkları, b: B takımının aldıkları */
  rows: ReportRow[]
  winsA: number
  winsB: number
  gamesA: number
  gamesB: number
  winner: 'a' | 'b' | 'tie' | 'early'
}

function value(list: TradedPlayer[], cat: Cat): number | null {
  const sum = (k: string) => list.reduce((s, p) => s + (p.totals[k] ?? 0), 0)
  const r = RATIO[cat]
  if (!r) return sum(cat)
  const den = sum(r[1])
  return den > 0 ? sum(r[0]) / den : null
}

export function judge(t: TradeItem, cats: Cat[]): TradeVerdict {
  const gotA = t.b.gives, gotB = t.a.gives
  const usable = orderCats(cats).filter((c) => (RATIO[c] ?? [c]).every((k) => COLS.includes(k)))
  const rows = usable.map((cat): ReportRow => {
    const a = value(gotA, cat), b = value(gotB, cat)
    const winner = a === null || b === null || Math.abs(a - b) < 1e-9 ? null : (a > b) !== lowerIsBetter(cat) ? 'a' : 'b'
    return { cat, a, b, winner }
  })
  const games = (l: TradedPlayer[]) => l.reduce((s, p) => s + p.gp, 0)
  const winsA = rows.filter((r) => r.winner === 'a').length, winsB = rows.filter((r) => r.winner === 'b').length
  const gamesA = games(gotA), gamesB = games(gotB)
  const early = Math.max(gamesA, gamesB) < MIN_GAMES
  return { rows, winsA, winsB, gamesA, gamesB, winner: early ? 'early' : winsA > winsB ? 'a' : winsB > winsA ? 'b' : 'tie' }
}

/** Takas günü ziyaretçinin saatiyle, Yahoo'daki gibi (ör. "23 Kasım"); takas anı yoksa kayıttaki gün */
export const tradeDay = (t: Pick<TradeItem, 'date' | 'at'>, timeZone?: string) =>
  new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', timeZone: t.at ? timeZone : 'UTC' }).format(new Date(t.at ?? `${t.date}T12:00:00Z`))

export const fmtTotal = (v: number | null, cat: Cat) => (v === null ? '-' : isPct(cat) ? `${(v * 100).toFixed(1)}%` : cat === 'ATO' ? v.toFixed(2) : String(Math.round(v)))
