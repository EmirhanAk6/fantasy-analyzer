// İstatistik görünümü, Z-skor ve takas hesapları (saf fonksiyonlar)
import type { Cat, Player } from '../api/types'

export const ALL_CATS: Cat[] = ['PTS', 'REB', 'AST', 'STL', 'BLK', 'FG3M', 'FG_PCT', 'FT_PCT', 'TOV']
export const COUNTING_CATS: Cat[] = ['PTS', 'REB', 'AST', 'STL', 'BLK', 'FG3M', 'TOV']
export const CAT_LABEL: Record<Cat, string> = {
  PTS: 'PTS', REB: 'REB', AST: 'AST', STL: 'STL', BLK: 'BLK', FG3M: '3PM', FG_PCT: 'FG%', FT_PCT: 'FT%', TOV: 'TOV',
}

export type StatMode = 'avg' | 'l15' | 'tot' | 'ros'
export const MODES: { id: StatMode; label: string }[] = [
  { id: 'avg', label: 'Maç Başı' },
  { id: 'l15', label: 'Son 15 Gün' },
  { id: 'tot', label: 'Şu Ana Kadar (Toplam)' },
  { id: 'ros', label: 'Kalan Sezon (Tahmin)' },
]
export const MODE_SHORT: Record<StatMode, string> = {
  avg: 'maç başı', l15: 'son 15 gün, maç başı', tot: 'toplam', ros: 'kalan sezon tahmini',
}
export const MODE_HINTS: Record<StatMode, string> = {
  avg: '',
  tot: 'Bu sezon şu ana kadar yapılan toplam istatistikler. Renkler ve Z-skor maç başı performansa göre.',
  l15: 'Son 15 günün maç başı ortalamaları. Z-skor ve renkler de son 15 güne göre. GP: son 15 gündeki maç sayısı.',
  ros: 'Kalan sezon tahmini = (sezon ortalaması ile son 15 gün formunun karışımı) × beklenen maç. Form ağırlığı son 15 günde oynanan maça göre %0-40 arası. Sakat oyuncuların dönüş tarihine kadar kaçıracağı maçlar düşülür. GP: beklenen / kalan maç.',
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

/** Seçili görünüme göre sayaç istatistiği (PTS, FGM, MIN ...). */
export function statVal(p: Player, key: string, mode: StatMode): number {
  if (mode === 'avg') return num(p[key])
  const suffix = { l15: 'L15', tot: 'TOT', ros: 'ROS' }[mode]
  return num(p[`${key}_${suffix}`])
}

export const isPerGame = (mode: StatMode) => mode === 'avg' || mode === 'l15'

export function fmtVal(v: number, mode: StatMode): string {
  return isPerGame(mode) ? v.toFixed(1) : Math.round(v).toString()
}

/** Kategori Z-skoru; son 15 gün görünümünde form Z-skoru. */
export function zOf(p: Player, cat: Cat, mode: StatMode): number {
  return num(mode === 'l15' ? p[`${cat}_Z_L15`] : p[`${cat}_Z`])
}

/** Yüzde kategorisi değeri (0-1). */
export function pctOf(p: Player, cat: 'FG_PCT' | 'FT_PCT', mode: StatMode): number {
  return num(mode === 'l15' ? p[`${cat}_L15`] : p[cat])
}

/** Punt edilen kategoriler hariç toplam Z. */
export function currentZ(p: Player, punts: Cat[], mode: StatMode): number {
  const z = ALL_CATS.filter((c) => !punts.includes(c)).reduce((s, c) => s + zOf(p, c, mode), 0)
  return Math.round(z * 100) / 100
}

/** Form trendi: (son 15 gün Z − sezon Z), punt hariç. Son 15 günde maç yoksa null. */
export function formTrend(p: Player, punts: Cat[]): number | null {
  if (!p.GP_L15) return null
  return ALL_CATS.filter((c) => !punts.includes(c)).reduce(
    (s, c) => s + num(p[`${c}_Z_L15`]) - num(p[`${c}_Z`]), 0,
  )
}

export const isOut = (status: string | null | undefined) => (status || '').toLowerCase().startsWith('out')

/** Z-skora göre renk (ısı haritası). */
export function zColor(z: number): { color: string; fontWeight: number } {
  if (z >= 1.5) return { color: '#28a745', fontWeight: 700 }
  if (z >= 0.5) return { color: '#75c786', fontWeight: 400 }
  if (z <= -1.5) return { color: '#dc3545', fontWeight: 700 }
  if (z <= -0.5) return { color: '#e47d86', fontWeight: 400 }
  return { color: '#ffffff', fontWeight: 400 }
}

/** Ligdeki sıraya göre renk: ilk üçte bir yeşil, son üçte bir kırmızı. */
export function rankColor(rank: number, n: number): string {
  const third = Math.ceil(n / 3)
  if (rank <= third) return '#28a745'
  if (rank > n - third) return '#dc3545'
  return '#ffffff'
}

// ---------- Takas ----------
export const FREE_AGENT = 'Free Agent'

/** Ligdeki fantazi takımları (Free Agent hariç), alfabetik. */
export function fantasyTeams(players: Player[]): string[] {
  return [...new Set(players.map((p) => p.FANTASY_TEAM).filter((t) => t && t !== FREE_AGENT))]
    .sort((a, b) => a.localeCompare(b, 'tr'))
}

/** Bir fantazi takımının oyuncuları, seçili görünümdeki Z-skora göre büyükten küçüğe. */
export function teamRoster(players: Player[], team: string, punts: Cat[], mode: StatMode): Player[] {
  if (!team) return []
  return players
    .filter((p) => p.FANTASY_TEAM === team)
    .sort((a, b) => currentZ(b, punts, mode) - currentZ(a, punts, mode))
}

export interface CategoryDiff {
  label: string
  a: string
  b: string
  diff: string
  good: boolean | null // null = fark yok / hesaplanamaz
  subA?: string
  subB?: string
}

export function tradeCategories(teamA: Player[], teamB: Player[], mode: StatMode): CategoryDiff[] {
  const sum = (team: Player[], key: string) => team.reduce((s, p) => s + statVal(p, key, mode), 0)
  const rows: CategoryDiff[] = COUNTING_CATS.map((cat) => {
    const a = sum(teamA, cat)
    const b = sum(teamB, cat)
    const d = a - b
    const good = Math.abs(d) < 1e-9 ? null : cat === 'TOV' ? d < 0 : d > 0
    return { label: CAT_LABEL[cat], a: fmtVal(a, mode), b: fmtVal(b, mode), diff: `${d > 0 ? '+' : ''}${fmtVal(d, mode)}`, good }
  })
  // FG% ve FT%: isabet / deneme toplamından
  for (const [label, made, att] of [['FG%', 'FGM', 'FGA'], ['FT%', 'FTM', 'FTA']] as const) {
    const mA = sum(teamA, made), aA = sum(teamA, att), mB = sum(teamB, made), aB = sum(teamB, att)
    const pA = aA > 0 ? mA / aA : null
    const pB = aB > 0 ? mB / aB : null
    const fmt = (p: number | null) => (p === null ? '-' : `${(p * 100).toFixed(1)}%`)
    let diff = '-'
    let good: boolean | null = null
    if (pA !== null && pB !== null) {
      const d = (pA - pB) * 100
      diff = `${d > 0 ? '+' : ''}${d.toFixed(1)} puan`
      good = Math.abs(d) < 0.05 ? null : d > 0
    }
    rows.push({
      label, a: fmt(pA), b: fmt(pB), diff, good,
      subA: pA === null ? undefined : `${fmtVal(mA, mode)}/${fmtVal(aA, mode)}`,
      subB: pB === null ? undefined : `${fmtVal(mB, mode)}/${fmtVal(aB, mode)}`,
    })
  }
  return rows
}

// ---------- Takas sonrası takım durumu ----------
export interface TeamTotals {
  team: string
  players: number
  z: number
  /** Sayaç kategorileri toplam; FG_PCT / FT_PCT oran (0-1), deneme yoksa null. */
  cats: Record<Cat, number | null>
  made: Record<'FG' | 'FT', [number, number]>
}

/** Verilen oyuncunun gideceği takım: eklendiği andaki karşı takım, yoksa şu an seçili karşı takım. */
export function giveTarget(id: number, otherTeam: string, giveTo: Record<number, string> = {}): string {
  return giveTo[id] || otherTeam
}

/**
 * Takası uygula: alınanlar `myTeam`e, verilenler kendi hedef takımlarına (`giveTo`, yoksa `otherTeam`) geçer.
 * Böylece aynı pencerede birden çok takımla yapılan takaslar doğru takımlara dağıtılır.
 * Hedef takım belli değilse oyuncu yerinde kalır.
 */
export function applyTrade(
  players: Player[], receive: number[], give: number[], myTeam: string, otherTeam: string, giveTo: Record<number, string> = {},
): Player[] {
  const moves = new Map<number, string>()
  if (myTeam) receive.forEach((id) => moves.set(id, myTeam))
  give.forEach((id) => {
    const dest = giveTarget(id, otherTeam, giveTo)
    if (dest) moves.set(id, dest)
  })
  if (!moves.size) return players
  return players.map((p) => (moves.has(p.PLAYER_ID) ? { ...p, FANTASY_TEAM: moves.get(p.PLAYER_ID)! } : p))
}

/** Bir fantazi takımının seçili görünümdeki kategori toplamları ve toplam Z'si. */
export function teamTotals(players: Player[], team: string, punts: Cat[], mode: StatMode): TeamTotals {
  const roster = players.filter((p) => p.FANTASY_TEAM === team)
  const sum = (key: string) => roster.reduce((s, p) => s + statVal(p, key, mode), 0)
  const cats = {} as Record<Cat, number | null>
  for (const c of COUNTING_CATS) cats[c] = sum(c)
  const fg: [number, number] = [sum('FGM'), sum('FGA')]
  const ft: [number, number] = [sum('FTM'), sum('FTA')]
  cats.FG_PCT = fg[1] > 0 ? fg[0] / fg[1] : null
  cats.FT_PCT = ft[1] > 0 ? ft[0] / ft[1] : null
  const z = Math.round(roster.reduce((s, p) => s + currentZ(p, punts, mode), 0) * 100) / 100
  return { team, players: roster.length, z, cats, made: { FG: fg, FT: ft } }
}

/** Ligdeki sıra (1 = en iyi). TOV'da az olan iyidir; değeri olmayan takım en sona. */
export function leagueRank(all: TeamTotals[], team: string, key: Cat | 'Z'): number {
  const val = (t: TeamTotals) => (key === 'Z' ? t.z : t.cats[key])
  const me = all.find((t) => t.team === team)
  if (!me) return 0
  const v = val(me)
  if (v === null) return all.length
  const better = all.filter((t) => {
    const o = val(t)
    return o !== null && (key === 'TOV' ? o < v - 1e-9 : o > v + 1e-9)
  })
  return better.length + 1
}

export interface ImpactRow {
  cat: Cat
  label: string
  before: string
  after: string
  diff: string
  good: boolean | null
  punted: boolean
  rankBefore: number
  rankAfter: number
}

export interface TeamImpact {
  team: string
  leagueSize: number
  before: TeamTotals
  after: TeamTotals
  zRankBefore: number
  zRankAfter: number
  rows: ImpactRow[]
  roster: { player: Player; incoming: boolean }[]
  outgoing: Player[]
}

/** Takas öncesi/sonrası takım durumu: kategori toplamları, lig sıraları ve yeni kadro. */
export function tradeImpact(
  players: Player[], receive: number[], give: number[], myTeam: string, otherTeam: string, punts: Cat[], mode: StatMode,
  giveTo: Record<number, string> = {},
): TeamImpact[] {
  const after = applyTrade(players, receive, give, myTeam, otherTeam, giveTo)
  const teams = fantasyTeams(players)
  const allBefore = teams.map((t) => teamTotals(players, t, punts, mode))
  const allAfter = teams.map((t) => teamTotals(after, t, punts, mode))
  const pct = (v: number | null) => (v === null ? '-' : `${(v * 100).toFixed(1)}%`)

  // Takasa katılan tüm takımlar: benim takımım, seçili karşı takım, alınan oyuncuların takımları, verilenlerin hedefleri
  const byId = new Map(players.map((p) => [p.PLAYER_ID, p]))
  const involved = [
    myTeam, otherTeam,
    ...receive.map((id) => byId.get(id)?.FANTASY_TEAM ?? ''),
    ...give.map((id) => giveTarget(id, otherTeam, giveTo)),
  ]
  return [...new Set(involved)].filter((t) => t && t !== FREE_AGENT && teams.includes(t)).map((team) => {
    const b = allBefore.find((t) => t.team === team)!
    const a = allAfter.find((t) => t.team === team)!
    const rows: ImpactRow[] = ALL_CATS.map((cat) => {
      const vb = b.cats[cat], va = a.cats[cat]
      const isPct = cat === 'FG_PCT' || cat === 'FT_PCT'
      let diff = '-'
      let good: boolean | null = null
      if (vb !== null && va !== null) {
        const d = isPct ? (va - vb) * 100 : va - vb
        const eps = isPct ? 0.05 : 1e-9
        diff = isPct ? `${d > 0 ? '+' : ''}${d.toFixed(1)} puan` : `${d > 0 ? '+' : ''}${fmtVal(d, mode)}`
        good = Math.abs(d) < eps ? null : cat === 'TOV' ? d < 0 : d > 0
      }
      return {
        cat, label: CAT_LABEL[cat],
        before: isPct ? pct(vb) : fmtVal(vb ?? 0, mode),
        after: isPct ? pct(va) : fmtVal(va ?? 0, mode),
        diff, good, punted: punts.includes(cat),
        rankBefore: leagueRank(allBefore, team, cat),
        rankAfter: leagueRank(allAfter, team, cat),
      }
    })
    const beforeIds = new Set(players.filter((p) => p.FANTASY_TEAM === team).map((p) => p.PLAYER_ID))
    const roster = teamRoster(after, team, punts, mode).map((p) => ({ player: p, incoming: !beforeIds.has(p.PLAYER_ID) }))
    const afterIds = new Set(roster.map((r) => r.player.PLAYER_ID))
    const outgoing = players.filter((p) => beforeIds.has(p.PLAYER_ID) && !afterIds.has(p.PLAYER_ID))
    return {
      team, leagueSize: teams.length, before: b, after: a,
      zRankBefore: leagueRank(allBefore, team, 'Z'), zRankAfter: leagueRank(allAfter, team, 'Z'),
      rows, roster, outgoing,
    }
  })
}
