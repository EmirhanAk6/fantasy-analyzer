// Takas oylaması: kişisel link, anlık görüntü (oylama açıldığı andaki istatistikler) ve gösterim hesapları.
import type { Cat, GameLog, Player, PollCheck, PollTurnout, RuleTier } from '../api/types'
import {
  DEFAULT_CATS, fmtCat, isOut, isPct, lowerIsBetter, orderCats, RATIO, statVal, type StatMode, type TeamImpact,
} from './stats'

export const VOTE_HASH = 'oylama'
export const ADMIN_HASH = 'yonetim'

/** Anlık görüntüdeki görünümler (toplam görünümü oylamada anlamsız: maç sayıları farklı) */
export type SnapMode = 'avg' | 'l15' | 'ros'
export const SNAP_MODES: { id: SnapMode; label: string }[] = [
  { id: 'avg', label: 'Maç başı' },
  { id: 'l15', label: 'Son 15 gün' },
  { id: 'ros', label: 'Kalan sezon' },
]

export interface SnapInjury {
  status: string; type: string | null; return: string | null; note: string | null; missed: number | null
  /** Dönüşe kalan maç (eski anlık görüntülerde yok) */
  games_left?: number | null
}

export interface SnapPlayer {
  id: number
  name: string
  nba_team: string | null
  position: string
  /** görünüm → istatistik (sayaçlar + oranların pay/paydaları + GP) */
  stats: Record<SnapMode, Record<string, number>>
  injury: SnapInjury | null
  /** Yeniden eskiye son maçlar (alınamadıysa boş) */
  games: GameLog[]
}

export interface SnapTeammate { name: string; status: string; type: string | null; return: string | null; games_left?: number | null }

export interface SnapImpactRow { cat: Cat; label: string; before: string; after: string; rankBefore: number; rankAfter: number; good: boolean | null }

export interface Snapshot {
  version: 1
  created_at: string
  cats: Cat[]
  /** a: A takımının verdikleri, b: B takımının verdikleri */
  sides: { a: SnapPlayer[]; b: SnapPlayer[] }
  /** NBA takımı → o takımdaki sakatlar (takastaki oyuncular hariç) */
  team_injuries: Record<string, SnapTeammate[]>
  /** Takasın tarafları için lig sırası etkisi (maç başı) */
  impact: { team: string; leagueSize: number; rows: SnapImpactRow[] }[]
}

// ---------- Kişisel link ----------
/** '#oylama/ANAHTAR' → anahtar; '#oylama' → null; başka sekme → undefined. */
export function parseVoteHash(hash: string): string | null | undefined {
  const h = hash.replace(/^#/, '')
  if (h === VOTE_HASH) return null
  if (!h.startsWith(`${VOTE_HASH}/`)) return undefined
  const token = decodeURIComponent(h.slice(VOTE_HASH.length + 1)).trim()
  return /^[A-Za-z0-9_-]{16,100}$/.test(token) ? token : null
}

/** Yöneticinin kopyalayacağı kişisel link (anahtar adresin # kısmında: sunucuya gitmez). */
export function personalLink(origin: string, pathname: string, leagueId: string, token: string): string {
  return `${origin}${pathname}?lig=${encodeURIComponent(leagueId)}#${VOTE_HASH}/${token}`
}

export function inviteMessage(name: string | null, team: string, link: string): string {
  const hi = name ? `Merhaba ${name},` : 'Merhaba,'
  return `${hi} DÜZGÜN LİG takas oylamaları için ${team} takımına özel linkin:\n${link}\n\n`
    + 'Linki oy vereceğin cihazda aç: ilk açtığın cihaza (tarayıcıya) bağlanır, başka cihazda çalışmaz. '
    + 'Kimseyle paylaşma. Yer imlerine ekleyebilirsin; yeni oylamalar hep burada görünecek.'
}

/** Tarayıcıya özel rastgele cihaz kimliği (base64url, 22 karakter). Kişisel link ilk açıldığı cihaza bağlanır. */
export function newDeviceId(bytes: Uint8Array = crypto.getRandomValues(new Uint8Array(16))): string {
  let bin = ''
  bytes.forEach((b) => { bin += String.fromCharCode(b) })
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function pollAnnouncement(teamA: string, teamB: string, closesAt: Date): string {
  return `🗳️ Yeni takas oylaması: ${teamA} ⇄ ${teamB}. Kişisel linkinden oyunu ver. `
    + `Son: ${closesAt.toLocaleString('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}. `
    + 'Takasın geçmesi için 4 onay gerekiyor.'
}

// ---------- Anlık görüntü ----------
/** Kaydedilen istatistik anahtarları: ligin sayaç kategorileri + oranların pay/paydaları + GP. */
export function snapKeys(cats: Cat[]): string[] {
  const keys = new Set<string>(['GP', 'MIN'])
  for (const c of cats) {
    const r = RATIO[c]
    if (r) { keys.add(r[0]); keys.add(r[1]) } else keys.add(c)
  }
  return [...keys]
}

const MODE_SRC: Record<SnapMode, StatMode> = { avg: 'avg', l15: 'l15', ros: 'ros' }

function snapPlayer(p: Player, cats: Cat[], games: GameLog[]): SnapPlayer {
  const keys = snapKeys(cats)
  const stats = {} as SnapPlayer['stats']
  for (const m of SNAP_MODES) {
    const row: Record<string, number> = {}
    for (const k of keys) {
      // GP: maç başında sezonda oynanan, son 15 günde o dönemde oynanan, kalan sezonda beklenen maç
      row[k] = k === 'GP' ? Number((m.id === 'avg' ? p.GP : m.id === 'l15' ? p.GP_L15 : p.GP_ROS) ?? 0) : statVal(p, k, MODE_SRC[m.id])
      row[k] = Math.round(row[k] * 1000) / 1000
    }
    stats[m.id] = row
  }
  return {
    id: p.PLAYER_ID, name: p.PLAYER_NAME, nba_team: p.TEAM_ABBREVIATION, position: p.POSITION,
    stats, games,
    injury: p.INJ_STATUS
      ? { status: p.INJ_STATUS, type: p.INJ_TYPE, return: p.INJ_RETURN, note: p.INJ_NOTE, missed: p.GP_MISSED_INJ, games_left: gamesLeft(p) }
      : null,
  }
}

/** Dönüşe kalan maç: takvimden kesin sayı (INJ_GAMES_LEFT), yoksa kaçıracağı tahmini maç (GP_MISSED_INJ, yuvarlanmış). */
export function gamesLeft(p: Player): number | null {
  if (!p.INJ_STATUS || p.INJ_STATUS === 'Out For Season') return null
  if (typeof p.INJ_GAMES_LEFT === 'number') return p.INJ_GAMES_LEFT
  return p.INJ_RETURN && typeof p.GP_MISSED_INJ === 'number' ? Math.round(p.GP_MISSED_INJ) : null
}

const fmtDay = (d: string) => {
  const [, m, day] = d.slice(0, 10).split('-')
  return m && day ? `${Number(day)}.${m}` : d
}

/** Dönüş metni: "3 maç sonra dönüyor (tahmini 12.12)", "Sonraki maçta dönebilir", "Maç günü karar" ... */
export function returnText(inj: { status: string; return: string | null; games_left?: number | null }): string {
  if (inj.status === 'Out For Season') return 'Sezonu kapattı'
  const date = inj.return ? ` (tahmini ${fmtDay(inj.return)})` : ''
  const left = inj.games_left
  if (typeof left === 'number') {
    if (left <= 0) return `Sonraki maçta dönebilir${date}`
    return `${left} maç sonra dönüyor${date}`
  }
  if (!isOut(inj.status)) return 'Maç günü karar verilecek'
  return 'Dönüş tarihi belirsiz'
}

/** Takastaki oyuncuların NBA takımlarındaki diğer sakatlar. */
export function teamInjuries(all: Player[], traded: Player[]): Record<string, SnapTeammate[]> {
  const ids = new Set(traded.map((p) => p.PLAYER_ID))
  const out: Record<string, SnapTeammate[]> = {}
  for (const team of new Set(traded.map((p) => p.TEAM_ABBREVIATION).filter((t): t is string => !!t))) {
    out[team] = all
      .filter((p) => p.TEAM_ABBREVIATION === team && p.INJ_STATUS && !ids.has(p.PLAYER_ID))
      .sort((x, y) => Number(isOut(y.INJ_STATUS)) - Number(isOut(x.INJ_STATUS)) || x.PLAYER_NAME.localeCompare(y.PLAYER_NAME))
      .map((p) => ({ name: p.PLAYER_NAME, status: p.INJ_STATUS, type: p.INJ_TYPE, return: p.INJ_RETURN, games_left: gamesLeft(p) }))
  }
  return out
}

export function buildSnapshot(
  gaveA: Player[], gaveB: Player[], all: Player[], games: Record<number, GameLog[]>, cats: Cat[] = DEFAULT_CATS,
  impact: TeamImpact[] = [], now = new Date(),
): Snapshot {
  const ordered = orderCats(cats)
  return {
    version: 1,
    created_at: now.toISOString(),
    cats: ordered,
    sides: {
      a: gaveA.map((p) => snapPlayer(p, ordered, games[p.PLAYER_ID] ?? [])),
      b: gaveB.map((p) => snapPlayer(p, ordered, games[p.PLAYER_ID] ?? [])),
    },
    team_injuries: teamInjuries(all, [...gaveA, ...gaveB]),
    impact: impact.map((t) => ({
      team: t.team, leagueSize: t.leagueSize,
      rows: t.rows.map((r) => ({ cat: r.cat, label: r.label, before: r.before, after: r.after, rankBefore: r.rankBefore, rankAfter: r.rankAfter, good: r.good })),
    })),
  }
}

// ---------- Gösterim ----------
const val = (row: Record<string, number> | undefined, key: string) => (row && Number.isFinite(row[key]) ? row[key] : 0)

/** Oyuncunun kategori değeri (oranlar pay/paydadan; payda yoksa null). */
export function snapVal(p: SnapPlayer, cat: Cat, mode: SnapMode): number | null {
  return snapTotal([p], cat, mode)
}

/** Paket toplamı: sayaçlar toplanır; oranlar toplam isabet / toplam deneme (yüzdelerin ortalaması değil). */
export function snapTotal(players: SnapPlayer[], cat: Cat, mode: SnapMode): number | null {
  const sum = (k: string) => players.reduce((s, p) => s + val(p.stats[mode], k), 0)
  const r = RATIO[cat]
  if (!r) return sum(cat)
  const att = sum(r[1])
  return att > 0 ? sum(r[0]) / att : null
}

/** Oranın altındaki küçük yazı: isabet/deneme (ör. 10.8/20.8). */
export function snapRatioSub(players: SnapPlayer[], cat: Cat, mode: SnapMode): string | null {
  const r = RATIO[cat]
  if (!r || !isPct(cat)) return null
  const sum = (k: string) => players.reduce((s, p) => s + val(p.stats[mode], k), 0)
  const f = (v: number) => (mode === 'ros' ? Math.round(v).toString() : v.toFixed(1))
  return sum(r[1]) > 0 ? `${f(sum(r[0]))}/${f(sum(r[1]))}` : null
}

export const fmtSnap = (v: number | null, cat: Cat, mode: SnapMode) => fmtCat(v, cat, MODE_SRC[mode])

export interface PackageRow { cat: Cat; a: number | null; b: number | null; subA: string | null; subB: string | null; winner: 'a' | 'b' | null }

/** İki paketin (A'nın ve B'nin verdikleri) kategori kategori karşılaştırması; kazanan taraf (TOV'da az olan). */
export function packageCompare(a: SnapPlayer[], b: SnapPlayer[], cats: Cat[], mode: SnapMode): PackageRow[] {
  return cats.map((cat) => {
    const va = snapTotal(a, cat, mode), vb = snapTotal(b, cat, mode)
    const w = better(cat, va, vb)
    return { cat, a: va, b: vb, subA: snapRatioSub(a, cat, mode), subB: snapRatioSub(b, cat, mode), winner: w === null ? null : w ? 'a' : 'b' }
  })
}

/** Maç kaydından kategori değeri (yüzdeler o maçın isabet/denemesinden). */
export function gameVal(g: GameLog, cat: Cat): number | null {
  const r = RATIO[cat]
  const n = (k: string) => Number((g as unknown as Record<string, number | null>)[k] ?? 0)
  if (!r) return (g as unknown as Record<string, number | null>)[cat] ?? null
  return n(r[1]) > 0 ? n(r[0]) / n(r[1]) : null
}

/** Son n maçın ortalaması: kategori → değer (oranlar toplam isabet / toplam deneme; maç yoksa null). */
/** Son n oynadığı maçın ortalaması (oynamadığı takım maçları, dnp, sayılmaz). */
export function gamesAverage(games: GameLog[], cats: Cat[], n = 5): Partial<Record<Cat, number | null>> {
  const g = games.filter((x) => !x.dnp).slice(0, n)
  const sum = (k: string) => g.reduce((s, x) => s + Number((x as unknown as Record<string, number | null>)[k] ?? 0), 0)
  const out: Partial<Record<Cat, number | null>> = {}
  for (const cat of cats) {
    const r = RATIO[cat]
    out[cat] = !g.length ? null : r ? (sum(r[1]) > 0 ? sum(r[0]) / sum(r[1]) : null) : sum(cat) / g.length
  }
  return out
}

/** Değer ortalamadan iyi mi (TOV'da az olan iyi): true/false/null (fark yok). */
export function better(cat: Cat, value: number | null, base: number | null): boolean | null {
  if (value === null || base === null) return null
  const eps = isPct(cat) ? 0.005 : 0.05
  if (Math.abs(value - base) < eps) return null
  return lowerIsBetter(cat) ? value < base : value > base
}

/** Maç kaydı hücresi: yüzdelerde "9/21", sayaçlarda sayı. */
export function gameCell(g: GameLog, cat: Cat): string {
  const r = RATIO[cat]
  const rec = g as unknown as Record<string, number | null>
  if (r && isPct(cat)) return `${rec[r[0]] ?? 0}/${rec[r[1]] ?? 0}`
  if (r) { const v = gameVal(g, cat); return v === null ? '-' : v.toFixed(2) }
  const v = rec[cat]
  return v === null || v === undefined ? '-' : String(v)
}

/** Kalan süre metni: "17 sa 42 dk", 1 saatten azsa "42 dk", bittiyse "süre doldu". */
// ---------- Oylama süresi ve katılım (yönetici) ----------
export const DURATION_MIN_HOURS = 1
export const DURATION_MAX_HOURS = 168
export const DURATION_PRESETS = [6, 12, 24, 48, 72]

/** Yöneticinin girdiği süre geçerli mi; geçersizse hata metni. */
export function durationError(hours: number): string {
  if (!Number.isFinite(hours)) return 'Süre bir sayı olmalı.'
  if (hours < DURATION_MIN_HOURS || hours > DURATION_MAX_HOURS) return `Süre ${DURATION_MIN_HOURS}-${DURATION_MAX_HOURS} saat olmalı.`
  return ''
}

/** 36 → "1 gün 12 saat", 1.5 → "1 saat 30 dk" */
export function durationText(hours: number): string {
  const min = Math.round(hours * 60)
  const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60
  return [d && `${d} gün`, h && `${h} saat`, m && `${m} dk`].filter(Boolean).join(' ') || '0 dk'
}

/** Anlık sonuç metni (yönetici): "Şu an bitse GEÇER" + oy durumu; onay sayısı yok. */
export function checkText(c: PollCheck): { verdict: string; detail: string; league: string | null } {
  return {
    verdict: c.passes ? '✅ Şu an bitse GEÇER' : '❌ Şu an bitse GEÇMEZ',
    detail: `${c.votes_cast}/${c.voter_count} oy kullanıldı · bu oy sayısıyla gereken ${c.required_approvals} onay`,
    league: c.league_rule_differs && c.passes_league_rule !== null
      ? `Ligin şu anki kuralıyla: ${c.passes_league_rule ? 'geçer' : 'geçmez'} (bu oylama açıldığı kuralla biter)`
      : null,
  }
}

/** Yöneticiye katılım: oy kullananlar (önce kullanan önde) ve bekleyenler. Oyun içeriği yok. */
export function turnoutSplit(turnout: PollTurnout[]): { voted: PollTurnout[]; waiting: PollTurnout[] } {
  const voted = turnout.filter((t) => t.voted).sort((a, b) => (a.voted_at ?? '').localeCompare(b.voted_at ?? ''))
  return { voted, waiting: turnout.filter((t) => !t.voted) }
}

/** Katılım listesindeki ad: "Ahmet (Takım)" ya da sadece takım. */
export const turnoutName = (t: PollTurnout) => (t.display_name ? `${t.display_name} (${t.team_name})` : t.team_name)

export function timeLeft(closesAt: string | Date, now = new Date()): string {
  const ms = new Date(closesAt).getTime() - now.getTime()
  if (ms <= 0) return 'süre doldu'
  const min = Math.ceil(ms / 60_000)
  const h = Math.floor(min / 60)
  return h > 0 ? `${h} sa ${min % 60} dk` : `${min} dk`
}

/** Sakatlık durumu oylama açıldıktan sonra değişti mi (oyuncu artık listede yoksa: iyileşti). */
export function injuryChanged(snap: SnapInjury | null, current: Player | undefined): boolean {
  if (!current) return false
  const now = current.INJ_STATUS || ''
  return (snap?.status || '') !== now || (!!now && (snap?.return || null) !== (current.INJ_RETURN || null))
}

// ---------- Geçme kuralı (kademeli) ----------
export const RULE_MAX_TIERS = 6
export const RULE_MAX_VALUE = 30

/** min_votes'a göre büyükten küçüğe */
export const sortRule = (rule: RuleTier[]): RuleTier[] => [...rule].sort((a, b) => b.min_votes - a.min_votes)

/** Kullanılan oy sayısına göre gereken onay (kural boşsa 0). */
export function requiredFor(rule: RuleTier[], cast: number): number {
  return sortRule(rule).find((t) => cast >= t.min_votes)?.approvals ?? 0
}

/** Kademeler oy aralığıyla: [{from, to (null = üst sınır yok), approvals}], büyükten küçüğe. */
export function ruleRanges(rule: RuleTier[], maxVotes?: number): { from: number; to: number | null; approvals: number }[] {
  const sorted = sortRule(rule)
  return sorted
    .map((t, i) => {
      const upper = i === 0 ? null : sorted[i - 1].min_votes - 1
      const to = maxVotes === undefined ? upper : Math.min(upper ?? maxVotes, maxVotes)
      return { from: t.min_votes, to, approvals: t.approvals }
    })
    .filter((r) => r.to === null || r.to >= r.from)
}

/** "9-10 oy → 4 onay · 6-8 oy → 3 onay · 0-5 oy → 2 onay" (maxVotes: oylamadaki seçmen sayısı) */
export function ruleText(rule: RuleTier[], maxVotes?: number): string {
  return ruleRanges(rule, maxVotes)
    .map((r) => `${r.to === null ? `${r.from}+` : r.from === r.to ? r.from : `${r.from}-${r.to}`} oy → ${r.approvals} onay`)
    .join(' · ')
}

/** Sunucudaki doğrulamanın aynısı; hata metni ya da null. */
export function ruleError(rule: RuleTier[]): string | null {
  if (!rule.length || rule.length > RULE_MAX_TIERS) return `Kural 1-${RULE_MAX_TIERS} kademe olmalı.`
  for (const t of rule) {
    if (!Number.isInteger(t.min_votes) || !Number.isInteger(t.approvals)) return 'Değerler tam sayı olmalı.'
    if (t.min_votes < 0 || t.min_votes > RULE_MAX_VALUE || t.approvals < 1 || t.approvals > RULE_MAX_VALUE)
      return `Oy sayısı 0-${RULE_MAX_VALUE}, onay 1-${RULE_MAX_VALUE} olmalı.`
    if (t.min_votes && t.approvals > t.min_votes) return `${t.min_votes} oyla ${t.approvals} onay hiç toplanamaz.`
  }
  if (new Set(rule.map((t) => t.min_votes)).size !== rule.length) return 'Aynı oy sayısı iki kademede olamaz.'
  if (!rule.some((t) => t.min_votes === 0)) return 'En alttaki kademe 0 oydan başlamalı.'
  return null
}
