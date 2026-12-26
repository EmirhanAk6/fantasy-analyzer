// Takas karnesi: iki tarafın aldığı oyuncuların takastan sonraki toplamları ve maç başı ortalamaları (saf fonksiyonlar).
import type { Cat, TradeItem, TradedPlayer } from '../api/types'
import type { CardModel } from './shareCard'
import { CAT_LABEL, isPct, lowerIsBetter, orderCats, RATIO } from './stats'

/** Maç kaydından hesaplanabilen sütunlar (DD, OREB, 3PT% yok) */
const COLS = ['PTS', 'REB', 'AST', 'STL', 'BLK', 'FG3M', 'FGM', 'FGA', 'FTM', 'FTA', 'TOV']
/** total: takastan bugüne toplam; avg: her oyuncunun maç başı ortalamasının toplamı (oynadığı maç sayısından etkilenmez) */
export type ReportMode = 'total' | 'avg'

export interface ReportRow { cat: Cat; a: number | null; b: number | null; winner: 'a' | 'b' | null }

/** Bir tarafın aldığı oyuncuların değeri. Oranlar iki görünümde de toplam isabet/denemeden. Ortalamada kimse oynamadıysa null. */
function value(list: TradedPlayer[], cat: Cat, mode: ReportMode): number | null {
  const sum = (k: string) => list.reduce((s, p) => s + (p.totals[k] ?? 0), 0)
  const r = RATIO[cat]
  if (r) {
    const den = sum(r[1])
    return den > 0 ? sum(r[0]) / den : null
  }
  if (mode === 'total') return sum(cat)
  const played = list.filter((p) => p.gp > 0)
  return played.length ? played.reduce((s, p) => s + (p.totals[cat] ?? 0) / p.gp, 0) : null
}

/** Kategori satırları. a: A takımının aldıkları, b: B takımının aldıkları; winner: o kategoride iyi olan taraf */
export function reportRows(t: TradeItem, cats: Cat[], mode: ReportMode): ReportRow[] {
  const usable = orderCats(cats).filter((c) => (RATIO[c] ?? [c]).every((k) => COLS.includes(k)))
  return usable.map((cat) => {
    const a = value(t.b.gives, cat, mode), b = value(t.a.gives, cat, mode)
    const winner = a === null || b === null || Math.abs(a - b) < 1e-9 ? null : (a > b) !== lowerIsBetter(cat) ? 'a' : 'b'
    return { cat, a, b, winner }
  })
}

/** Takas günü ziyaretçinin saatiyle, Yahoo'daki gibi (ör. "23 Kasım"); takas anı yoksa kayıttaki gün */
export const tradeDay = (t: Pick<TradeItem, 'date' | 'at'>, timeZone?: string) =>
  new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', timeZone: t.at ? timeZone : 'UTC' }).format(new Date(t.at ?? `${t.date}T12:00:00Z`))

export const fmtReport = (v: number | null, cat: Cat, mode: ReportMode) =>
  (v === null ? '-' : isPct(cat) ? `${(v * 100).toFixed(1)}%` : cat === 'ATO' ? v.toFixed(2) : mode === 'avg' ? v.toFixed(1) : String(Math.round(v)))


/** Karnedeki takasın panoya kopyalanacak görsel modeli. */
export function reportCard(t: TradeItem, cats: Cat[], mode: ReportMode): CardModel {
  return {
    league: 'Takas Karnesi',
    title: `${tradeDay(t)} takası`,
    result: null,
    sideLabel: 'Alan',
    a: { team: t.a.team_name, players: t.b.gives.map((p) => p.name) },
    b: { team: t.b.team_name, players: t.a.gives.map((p) => p.name) },
    rows: reportRows(t, cats, mode).map((r) => ({
      label: CAT_LABEL[r.cat],
      a: fmtReport(r.a, r.cat, mode),
      b: fmtReport(r.b, r.cat, mode),
      winner: r.winner,
    })),
    note: mode === 'avg' ? 'Takastan sonra, maç başı ortalama' : 'Takastan sonra, toplam',
  }
}
