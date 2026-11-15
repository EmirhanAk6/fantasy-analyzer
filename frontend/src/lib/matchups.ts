// Haftalık eşleşme karşılaştırmaları (saf fonksiyonlar)
import type { Matchup, MatchupTeam } from '../api/types'

export const LOWER_BETTER = new Set(['TO', 'TOV'])

export type Result = 'W' | 'L' | 'T' | null

export interface WeekTeam extends MatchupTeam {
  opp: string | null // gerçek rakibin team_key'i
}

export interface HeadToHead {
  w: number
  l: number
  t: number
  res: Record<string, Result>
}

export function numVal(v: string | null | undefined): number | null {
  if (v === null || v === undefined) return null
  const t = String(v).replace(/,/g, '').trim()
  if (t === '' || t === '-' || t === '–') return null
  const n = parseFloat(t)
  return Number.isNaN(n) ? null : n
}

/** Skora sayılan kategoriler ve haftanın takımları (her takım gerçek rakibiyle). */
export function weekData(matchups: Matchup[]): { cats: string[]; teams: WeekTeam[] } {
  const first = matchups.find((m) => m.categories?.length)
  const cats = first ? first.categories.filter((c) => !c.display_only).map((c) => c.name) : []
  const teams: WeekTeam[] = []
  for (const m of matchups) {
    const [a, b] = m.teams
    if (a) teams.push({ ...a, opp: b ? b.team_key : null })
    if (b) teams.push({ ...b, opp: a ? a.team_key : null })
  }
  return { cats, teams }
}

/** a'nın b'ye karşı kategori sonuçları. */
export function headToHead(a: MatchupTeam, b: MatchupTeam, cats: string[]): HeadToHead {
  const out: HeadToHead = { w: 0, l: 0, t: 0, res: {} }
  for (const cat of cats) {
    const va = numVal(a.stats[cat])
    const vb = numVal(b.stats[cat])
    if (va === null || vb === null) {
      out.res[cat] = null
      continue
    }
    let r: Result = 'T'
    if (va !== vb) r = (LOWER_BETTER.has(cat) ? va < vb : va > vb) ? 'W' : 'L'
    out.res[cat] = r
    if (r === 'W') out.w++
    else if (r === 'L') out.l++
    else out.t++
  }
  return out
}

export const flip = (r: Result): Result => (r === 'W' ? 'L' : r === 'L' ? 'W' : r)

export interface PowerRow {
  team: WeekTeam
  mw: number
  ml: number
  mt: number
  pct: number // kategori kazanma oranı
}

/** "Herkes herkesle oynasaydı" sıralaması. */
export function powerRanking(teams: WeekTeam[], cats: string[]): PowerRow[] {
  return teams
    .map((t) => {
      let mw = 0, ml = 0, mt = 0, cw = 0, cl = 0, ct = 0
      for (const o of teams) {
        if (o.team_key === t.team_key) continue
        const h = headToHead(t, o, cats)
        cw += h.w; cl += h.l; ct += h.t
        if (h.w > h.l) mw++
        else if (h.w < h.l) ml++
        else mt++
      }
      return { team: t, mw, ml, mt, pct: (cw + 0.5 * ct) / Math.max(cw + cl + ct, 1) }
    })
    .sort((a, b) => b.mw - a.mw || b.pct - a.pct)
}

/** Takımın kategori bazında ligdeki sırası ("#3"). */
export function categoryRank(me: MatchupTeam, teams: MatchupTeam[], cat: string): string {
  const v = numVal(me.stats[cat])
  if (v === null) return '-'
  const better = teams.filter((t) => {
    const x = numVal(t.stats[cat])
    return x !== null && (LOWER_BETTER.has(cat) ? x < v : x > v)
  }).length
  return `#${better + 1}`
}
