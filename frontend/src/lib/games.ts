// Maç kayıtları: tek maçın kategori değeri ve oyuncunun maç başı ortalamasına göre ısı tonu.
import type { Cat, GameLog, Player } from '../api/types'
import { catVal, isPct, lowerIsBetter, RATIO } from './stats'

type Rec = Record<string, number | null | undefined>

/** Maçtaki kategori değeri (yüzdeler o maçın isabet/denemesinden; deneme yoksa null). */
export function gameValue(g: GameLog, cat: Cat): number | null {
  const r = g as unknown as Rec
  const ratio = RATIO[cat]
  if (!ratio) return typeof r[cat] === 'number' ? (r[cat] as number) : null
  const att = Number(r[ratio[1]] ?? 0)
  return att > 0 ? Number(r[ratio[0]] ?? 0) / att : null
}

/** Oyuncunun maç başı ortalaması (kategori → değer). */
export function seasonAverages(p: Player, cats: Cat[]): Partial<Record<Cat, number | null>> {
  const out: Partial<Record<Cat, number | null>> = {}
  for (const c of cats) out[c] = catVal(p, c, 'avg')
  return out
}

/** Maçın ortalamaya göre ısı tonu: iki kademe iyi/kötü (TOV'da az olan iyi).
 *  Sayaçlarda ölçek ortalamanın %25'i (en az 0.75), yüzdelerde 6 puan; az denemeli yüzdeler (≤2) renklenmez. */
export function gameHeat(cat: Cat, g: GameLog, avg: number | null | undefined): string {
  if (g.dnp) return 'fp-heat'
  const v = gameValue(g, cat)
  if (v === null || avg === null || avg === undefined) return 'fp-heat'
  let level: number
  if (isPct(cat)) {
    const att = Number((g as unknown as Rec)[RATIO[cat]![1]] ?? 0)
    if (att <= 2) return 'fp-heat'
    level = (v - avg) / 0.06
  } else {
    level = (v - avg) / Math.max(avg * 0.25, 0.75)
  }
  if (lowerIsBetter(cat)) level = -level
  if (level >= 2) return 'fp-heat fp-heat-p2'
  if (level >= 1) return 'fp-heat fp-heat-p1'
  if (level <= -2) return 'fp-heat fp-heat-n2'
  if (level <= -1) return 'fp-heat fp-heat-n1'
  return 'fp-heat'
}

/** "28.11" ve rakip: "@BOS" (deplasman) / "BOS". */
export function gameLabel(g: GameLog): { day: string; opp: string } {
  const [, m, d] = g.date.slice(0, 10).split('-')
  return { day: `${d}.${m}`, opp: `${g.home ? '' : '@'}${g.opp}` }
}

/** Gösterilecek maç satırları: oynadığı son `played` maç; aradaki art arda oynamadığı maçlar tek satırda (seri). */
export type GameItem =
  | { kind: 'game'; game: GameLog }
  | { kind: 'dnp'; games: GameLog[]; from: string; to: string }

export function gameItems(games: GameLog[], played: number): GameItem[] {
  const out: GameItem[] = []
  let n = 0
  for (const g of games) {
    if (n >= played) break
    if (!g.dnp) {
      out.push({ kind: 'game', game: g })
      n++
      continue
    }
    const last = out[out.length - 1]
    if (last?.kind === 'dnp') {
      last.games.push(g)
      last.from = g.date
    } else {
      out.push({ kind: 'dnp', games: [g], from: g.date, to: g.date })
    }
  }
  return out
}

/** Seri satırının etiketi: "26.10" ya da "28.10 – 25.11". */
export function dnpRange(from: string, to: string): string {
  const d = (s: string) => { const [, m, day] = s.slice(0, 10).split('-'); return `${day}.${m}` }
  return from === to ? d(from) : `${d(from)} – ${d(to)}`
}
