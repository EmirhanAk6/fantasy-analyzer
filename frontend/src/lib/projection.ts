// Haftalık eşleşme tahmini: şu anki skor + kalan maçların beklenen istatistikleri → kategori kategori kazanma ihtimali.
// Kalan maç başı değer = kalan sezon tahmininin maç başı hâli (sezon + son 15 gün harmanı). Oynama ihtimali geçmişten (AV_*).
import type { Cat, MatchupTeam, Player } from '../api/types'
import { numVal, type Result } from './matchups'
import { weekPlan, type ActiveOn, type TeamSchedule } from './schedule'
import { isPct, isRatio, lowerIsBetter, RATIO, statVal } from './stats'

/** Yahoo eşleşme sütunu → iç kategori adı (backend `config.YAHOO_CATS`) */
const YAHOO: Record<string, Cat> = {
  PTS: 'PTS', REB: 'REB', AST: 'AST', ST: 'STL', STL: 'STL', BLK: 'BLK', '3PTM': 'FG3M', '3PM': 'FG3M', TO: 'TOV', TOV: 'TOV',
  'FG%': 'FG_PCT', 'FT%': 'FT_PCT', '3PT%': 'FG3_PCT', 'A/T': 'ATO', DD: 'DD2', TD: 'TD3', OREB: 'OREB', DREB: 'DREB', FGM: 'FGM', FTM: 'FTM',
}
export const catOf = (name: string): Cat | undefined => YAHOO[name.replace('*', '').trim().toUpperCase()]

/** Bir maçtaki değerin varyansı ≈ ortalama × katsayı (sayı oynak, top çalma ve blok Poisson'a yakın). Yaklaşık değerler. */
const DISPERSION: Record<string, number> = { PTS: 2.8, REB: 1.5, DREB: 1.4, OREB: 1.2, AST: 1.5, FGM: 1.3, FTM: 1.8 }
/** Belirsiz (Day-To-Day) oyuncunun ilk maçında oynama ihtimali */
const DTD_FACTOR = 0.7

interface Dist { mean: number; var: number }
/** cur: şu ana kadar, rest: kalan maçlardan beklenen */
export interface CatProjection extends Dist { cur: number | null }
export interface TeamProjection {
  cats: Partial<Record<Cat, CatProjection>>
  /** Oynanmamış, kadroya sığan maç sayısı (her gün en iyi diziliş, yedekler dahil; Yahoo'nun "Remaining" sayısından farklı) */
  gamesLeft: number
}

function rate(p: Player, key: string): number {
  const gp = Number(p.GP_ROS) || 0
  return gp >= 1 ? statVal(p, key, 'ros') / gp : statVal(p, key, 'avg')
}

/** Kalan maçların sayaç toplamları (ortalama ve varyans). */
function remaining(roster: Player[], sched: TeamSchedule, days: string[], slots: string[], now: Date, cats: Cat[], keys: string[], active?: ActiveOn, limit?: number | null) {
  const plan = weekPlan(roster, sched, days, slots, now, cats, active, limit)
  const out = new Map<string, Dist>(keys.map((k) => [k, { mean: 0, var: 0 }]))
  const played = new Map<string, number>(keys.map((k) => [k, 0]))  // geçen günlerin tahmini hacmi (deneme sayısı bilinmiyorsa)
  const seen = new Set<number>()
  let gamesLeft = 0
  for (const d of plan.days) {
    for (const p of d.playing) {
      if (!d.starters.has(p.PLAYER_ID)) continue
      const g = plan.games.get(p.PLAYER_ID)!.find((x) => x.date === d.day)!
      if (g.left < 1) for (const k of keys) played.set(k, played.get(k)! + rate(p, k) * (1 - g.left))
      if (g.left <= 0) continue
      let play = Number((g.b2b ? p.AV_B2B : p.AV_OTHER) ?? p.AVAILABILITY ?? 0.92)
      if (g.left < 1) play = 1  // sahadaki oyuncu
      else if (String(p.INJ_STATUS || '').toLowerCase().includes('day') && !seen.has(p.PLAYER_ID)) play *= DTD_FACTOR
      seen.add(p.PLAYER_ID)
      gamesLeft += g.left
      for (const k of keys) {
        const s = rate(p, k) * g.left
        const o = out.get(k)!
        o.mean += play * s
        o.var += play * s * (DISPERSION[k] ?? 1.1) + play * (1 - play) * s * s
      }
    }
  }
  return { out, played, gamesLeft }
}

/** Takımın şu ana kadarki isabet/denemesi: "FGM/A" ya da ayrı FGM, FGA sütunlarından; yoksa null. */
export function currentRatio(stats: Record<string, string | null>, made: string, att: string): [number, number] | null {
  const label: Record<string, string> = { FG3M: '3PTM', FG3A: '3PTA', TOV: 'TO' }
  const read = (k: string) => numVal(stats[k] ?? stats[`${k}*`])
  const m = label[made] ?? made, a = label[att] ?? att
  const pair = stats[`${m}/A`] ?? stats[`${m}/A*`]
  if (pair && /^\d+\/\d+$/.test(pair.trim())) {
    const [x, y] = pair.split('/').map(Number)
    return [x, y]
  }
  const x = read(m), y = read(a)
  return x !== null && y !== null ? [x, y] : null
}

export function projectTeam(
  team: MatchupTeam, roster: Player[], sched: TeamSchedule, days: string[], slots: string[], now: Date, catNames: string[],
  active?: ActiveOn, limit?: number | null,
): TeamProjection {
  const cats = catNames.map(catOf).filter((c): c is Cat => !!c)
  const keys = [...new Set(cats.flatMap((c) => RATIO[c] ?? [c]))]
  const { out, played, gamesLeft } = remaining(roster, sched, days, slots, now, cats, keys, active, limit)
  const res: TeamProjection = { cats: {}, gamesLeft }
  for (const name of catNames) {
    const cat = catOf(name)
    if (!cat) continue
    const cur = numVal(team.stats[name])
    const ratio = RATIO[cat]
    if (!ratio) {
      const r = out.get(cat)!
      res.cats[cat] = { cur, mean: (cur ?? 0) + r.mean, var: r.var }
      continue
    }
    const [mk, ak] = ratio
    const m = out.get(mk)!, a = out.get(ak)!
    let base = currentRatio(team.stats, mk, ak)
    if (!base) {
      const att = cur === null ? 0 : played.get(ak)!
      base = [att * (cur ?? 0), att]
    }
    const made = base[0] + m.mean, att = base[1] + a.mean
    if (att <= 0) continue
    const mean = made / att
    const variance = isPct(cat)
      // Kalan şutların isabeti binom; deneme sayısı arttıkça oran oturur
      ? (a.mean * (a.mean > 0 ? (m.mean / a.mean) * (1 - m.mean / a.mean) : 0) * 1.15) / att ** 2
      : (m.var + mean ** 2 * a.var) / att ** 2
    res.cats[cat] = { cur, mean, var: variance }
  }
  return res
}

/** Standart normal birikimli dağılım (Abramowitz–Stegun 7.1.26). */
export function phi(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2)
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2)
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2
}

export interface Odds { win: number; tie: number; lose: number }

/** a'nın kategoriyi kazanma / berabere / kaybetme ihtimali. */
export function catOdds(cat: Cat, a: CatProjection, b: CatProjection): Odds {
  const d = (a.mean - b.mean) * (lowerIsBetter(cat) ? -1 : 1)
  const sd = Math.sqrt(a.var + b.var)
  if (sd < 1e-9) return { win: d > 1e-9 ? 1 : 0, tie: Math.abs(d) <= 1e-9 ? 1 : 0, lose: d < -1e-9 ? 1 : 0 }
  const half = isRatio(cat) ? 0 : 0.5  // sayaçlar tam sayı: yarım puanlık fark berabere demektir
  const win = 1 - phi((half - d) / sd)
  const lose = phi((-half - d) / sd)
  return { win, lose, tie: Math.max(0, 1 - win - lose) }
}

/** Kalan maç yazısı: ana sayı Out olanlar olmadan; dönmesi beklenen sakatların ekleyeceği maç ayrıca (tahmin ikisini de sayar). */
export function gamesText(healthy: number, withReturns: number): string {
  const n = Math.round(healthy), extra = Math.round(withReturns) - n
  return `${n} maç kaldı${extra > 0 ? ` · sakatlar dönerse +${extra}` : ''}`
}

export interface DuelProjection {
  cats: Partial<Record<Cat, Odds>>
  /** Beklenen kategori skoru */
  expected: { w: number; l: number; t: number }
  /** Haftayı kazanma ihtimali (kategoriler bağımsız sayılır) */
  match: Odds
}

export function duel(a: TeamProjection, b: TeamProjection): DuelProjection {
  const cats: DuelProjection['cats'] = {}
  const expected = { w: 0, l: 0, t: 0 }
  let dist = new Map<number, number>([[0, 1]])  // (galibiyet − mağlubiyet) dağılımı
  for (const c of Object.keys(a.cats) as Cat[]) {
    const x = a.cats[c], y = b.cats[c]
    if (!x || !y) continue
    const o = catOdds(c, x, y)
    cats[c] = o
    expected.w += o.win; expected.l += o.lose; expected.t += o.tie
    const next = new Map<number, number>()
    for (const [k, p] of dist) for (const [step, q] of [[1, o.win], [0, o.tie], [-1, o.lose]]) next.set(k + step, (next.get(k + step) ?? 0) + p * q)
    dist = next
  }
  const sum = (f: (k: number) => boolean) => [...dist].reduce((s, [k, p]) => s + (f(k) ? p : 0), 0)
  return { cats, expected, match: { win: sum((k) => k > 0), tie: sum((k) => k === 0), lose: sum((k) => k < 0) } }
}

/** Sonucu henüz açık kategori: iki tarafın da ihtimali %30'un üstünde */
export const isTossUp = (o: Odds | undefined) => !!o && o.win > 0.3 && o.win < 0.7
export const favored = (o: Odds | undefined): Result => (!o ? null : o.win > o.lose ? 'W' : o.win < o.lose ? 'L' : 'T')
/** "%0" ve "%100" kesinlik gibi okunmasın; sadece gerçekten bitmişse gösterilir */
export function pctText(v: number): string {
  const r = Math.round(v * 100)
  if (r >= 100 && v < 1) return '>%99'
  if (r <= 0 && v > 0) return '<%1'
  return `%${r}`
}

/** Tahmini değerler, eşleşme tablosunun metin biçiminde (karşılaştırma ve güç sıralaması aynı fonksiyonları kullansın). */
export function projectedStats(team: MatchupTeam, proj: TeamProjection, catNames: string[]): MatchupTeam {
  const stats = { ...team.stats }
  for (const n of catNames) {
    const c = catOf(n)
    const v = c && proj.cats[c]
    if (v) stats[n] = isPct(c) ? v.mean.toFixed(3).replace(/^0/, '') : c === 'ATO' ? v.mean.toFixed(2) : String(Math.round(v.mean))
  }
  return { ...team, stats }
}
