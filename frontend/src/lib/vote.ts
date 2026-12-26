// Takas oylaması: kişisel link, anlık görüntü (oylama açıldığı andaki istatistikler) ve gösterim hesapları.
import type { Cat, GameLog, Player, Poll, PollCheck, PollTurnout, RuleTier, VetoReason } from '../api/types'
import {
  DEFAULT_CATS, fmtCat, isOut, isPct, lowerIsBetter, orderCats, RATIO, statVal, type LeagueShift, type StatMode, type TeamImpact,
} from './stats'

export const VOTE_HASH = 'oylama'
export const ADMIN_HASH = 'yonetim'

/** Anlık görüntüdeki görünümler: sezon ortalaması, şu ana kadarki toplam, kalan sezonun tahmini toplamı */
export type SnapMode = 'avg' | 'tot' | 'ros'
/** Düğme yazısı iki satır: [kalın, ince] */
export const SNAP_MODES: { id: SnapMode; label: [string, string] }[] = [
  { id: 'avg', label: ['Sezon', 'ortalaması'] },
  { id: 'tot', label: ['Şu ana kadar', 'toplam'] },
  { id: 'ros', label: ['Kalan sezon', 'tahmini toplam'] },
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
  /** görünüm → istatistik (sayaçlar + oranların pay/paydaları + GP). `tot` eski oylamalarda yok: `snapRow` ortalama × maçtan hesaplar */
  stats: Partial<Record<SnapMode, Record<string, number>>>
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
  /** Bütün takımların kategori değerleri, takastan önce ve sonra (maç başı). Eski oylamalarda yok. */
  league?: LeagueShift[]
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

/** Lig sohbetine duyuru; gereken onay oylamanın kendi kuralından. */
export function pollAnnouncement(poll: Pick<Poll, 'team_a' | 'team_b' | 'closes_at' | 'approval_rule' | 'voter_count'>): string {
  const closesAt = new Date(poll.closes_at)
  return `🗳️ Yeni takas oylaması: ${poll.team_a.team_name} ⇄ ${poll.team_b.team_name}. Kişisel linkinden oyunu ver. `
    + `Son: ${closesAt.toLocaleString('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}. `
    + `Geçmesi için gereken onay, kullanılan oya göre: ${ruleText(poll.approval_rule, poll.voter_count)}.`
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

const MODE_SRC: Record<SnapMode, StatMode> = { avg: 'avg', tot: 'tot', ros: 'ros' }

function snapPlayer(p: Player, cats: Cat[], games: GameLog[]): SnapPlayer {
  const keys = snapKeys(cats)
  const stats: SnapPlayer['stats'] = {}
  for (const m of SNAP_MODES) {
    const row: Record<string, number> = {}
    for (const k of keys) {
      // GP: ortalamada ve toplamda oynadığı, kalan sezonda beklenen maç
      row[k] = k === 'GP' ? Number((m.id === 'ros' ? p.GP_ROS : p.GP) ?? 0) : statVal(p, k, MODE_SRC[m.id])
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
  impact: TeamImpact[] = [], league: LeagueShift[] = [], now = new Date(),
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
    league: league.map((t) => ({ team: t.team, now: roundCats(t.now), after: roundCats(t.after) })),
  }
}

const roundCats = (row: LeagueShift['now']): LeagueShift['now'] =>
  Object.fromEntries(Object.entries(row).map(([c, v]) => [c, typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : null]))

// ---------- Gösterim ----------
/** Görünümün satırı; eski oylamalarda toplam yok: maç başı × oynadığı maç. */
export function snapRow(p: SnapPlayer, mode: SnapMode): Record<string, number> | undefined {
  if (mode !== 'tot' || p.stats.tot) return p.stats[mode]
  const avg = p.stats.avg
  if (!avg) return undefined
  return Object.fromEntries(Object.entries(avg).map(([k, v]) => [k, k === 'GP' ? v : v * (avg.GP ?? 0)]))
}

const val = (row: Record<string, number> | undefined, key: string) => (row && Number.isFinite(row[key]) ? row[key] : 0)

/** Oyuncunun kategori değeri (oranlar pay/paydadan; payda yoksa null). */
export function snapVal(p: SnapPlayer, cat: Cat, mode: SnapMode): number | null {
  return snapTotal([p], cat, mode)
}

/** Paket toplamı: sayaçlar toplanır; oranlar toplam isabet / toplam deneme (yüzdelerin ortalaması değil). */
export function snapTotal(players: SnapPlayer[], cat: Cat, mode: SnapMode): number | null {
  const rows = players.map((p) => snapRow(p, mode))
  const sum = (k: string) => rows.reduce((s, row) => s + val(row, k), 0)
  const r = RATIO[cat]
  if (!r) return sum(cat)
  const att = sum(r[1])
  return att > 0 ? sum(r[0]) / att : null
}

/** Oranın altındaki küçük yazı: isabet/deneme (ör. 10.8/20.8). */
export function snapRatioSub(players: SnapPlayer[], cat: Cat, mode: SnapMode): string | null {
  const r = RATIO[cat]
  if (!r || !isPct(cat)) return null
  const rows = players.map((p) => snapRow(p, mode))
  const sum = (k: string) => rows.reduce((s, row) => s + val(row, k), 0)
  const f = (v: number) => (mode === 'avg' ? v.toFixed(1) : Math.round(v).toString())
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

// ---------- Oylama ekranı metinleri ----------
/** Kategorinin açık adı (kısaltmalar penceresi ve lig tablosunun başlığı) */
export const CAT_FULL: Record<Cat, string> = {
  PTS: 'Sayı', REB: 'Ribaund', AST: 'Asist', STL: 'Top çalma', BLK: 'Blok', FG3M: 'Atılan üçlük', FG_PCT: 'Saha içi şut yüzdesi',
  FT_PCT: 'Serbest atış yüzdesi', TOV: 'Top kaybı', FG3_PCT: 'Üçlük yüzdesi', DD2: 'Double-double', TD3: 'Triple-double',
  OREB: 'Hücum ribaundu', DREB: 'Savunma ribaundu', ATO: 'Asist / top kaybı oranı', FGM: 'Atılan saha içi şut', FTM: 'Atılan serbest atış',
}

/** Dar tabloda sayı: yüzde işareti yok ("44.9"), toplamlarda ondalık yok. */
export const cellText = (v: number | null, cat: Cat, mode: SnapMode) => fmtSnap(v, cat, mode).replace('%', '')

/** Dar sütunda oyuncu adı: "Shai Gilgeous-Alexander" → "Gilgeous-Alexander", "Jaren Jackson Jr." → "Jackson". */
export function surname(name: string): string {
  const parts = name.trim().split(/\s+/).filter((w) => !/^(jr|sr|ii|iii|iv|v)\.?$/i.test(w))
  return parts[parts.length - 1] ?? name
}

/** Aynı listede soyadı çakışanlara adın baş harfi eklenir: "J. Williams". */
export function shortNames(names: string[]): string[] {
  const last = names.map(surname)
  return names.map((n, i) => (last.filter((x) => x === last[i]).length > 1 ? `${n.trim()[0]}. ${last[i]}` : last[i]))
}

const POSITION: Record<string, string> = { G: 'Guard', F: 'Forvet', C: 'Pivot' }  // eski oylamalar ve Yahoo'da bulunamayanlar; Yahoo'dan gelen PG, SG ... aynen yazılır
export const positionText = (pos: string) => pos.split(/[-,]/).map((x) => POSITION[x] ?? x).filter((x) => x && x !== '-').join(' / ')

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']
/** '2027-01-02' → "2 Ocak" (short: "2 Oca") */
export function dayText(date: string, short = false): string {
  const [, m, d] = date.slice(0, 10).split('-').map(Number)
  const month = MONTHS[m - 1]
  return month && d ? `${d} ${short ? month.slice(0, 3) : month}` : date
}

const INJURY_TR: Record<string, string> = {
  ankle: 'Ayak bileği', knee: 'Diz', back: 'Sırt', wrist: 'El bileği', groin: 'Kasık', hamstring: 'Arka adale', calf: 'Baldır',
  shoulder: 'Omuz', hip: 'Kalça', foot: 'Ayak', toe: 'Ayak parmağı', hand: 'El', finger: 'Parmak', thumb: 'Başparmak', elbow: 'Dirsek',
  achilles: 'Aşil', quadriceps: 'Ön adale', quad: 'Ön adale', thigh: 'Uyluk', concussion: 'Beyin sarsıntısı', illness: 'Hastalık',
  adductor: 'İç adale', abdomen: 'Karın', ribs: 'Kaburga', rib: 'Kaburga', neck: 'Boyun', heel: 'Topuk', leg: 'Bacak', eye: 'Göz',
  nose: 'Burun', face: 'Yüz', chest: 'Göğüs', rest: 'Dinlenme', personal: 'Kişisel',
}
/** ESPN sakatlık türü Türkçe; bilinmeyen tür olduğu gibi. */
export const injuryType = (type: string | null | undefined) => (type ? INJURY_TR[type.trim().toLowerCase()] ?? type : '')

/** Kısa durum: "3 maç yok", "Sezonu kapattı", "Maç günü karar" ... */
export function injuryShort(inj: { status: string; games_left?: number | null }): string {
  if (inj.status === 'Out For Season') return 'Sezonu kapattı'
  if (!isOut(inj.status)) return 'Maç günü karar'
  if (typeof inj.games_left !== 'number') return 'Dönüşü belirsiz'
  return inj.games_left > 0 ? `${inj.games_left} maç yok` : 'Sonraki maçta dönebilir'
}

/** Güncel sakatlık: oyuncu listesindeyse oradan, değilse oylama açılırkenki kayıttan. */
export function liveInjury(p: SnapPlayer, current: Player | undefined): SnapInjury | null {
  if (!current) return p.injury
  if (!current.INJ_STATUS) return null
  return {
    status: current.INJ_STATUS, type: current.INJ_TYPE, return: current.INJ_RETURN, note: current.INJ_NOTE,
    missed: current.GP_MISSED_INJ, games_left: gamesLeft(current),
  }
}

const UNITS = ['', "'i", "'si", "'ü", "'ü", "'i", "'sı", "'si", "'i", "'u"]
const TENS = ['', "'u", "'si", "'u", "'ı", "'si", "'ı", "'i", "'i", "'ı"]
/** "10 kişiden 7'si oy verdi" */
export function turnoutText(cast: number, voters: number): string {
  if (!cast) return `${voters} kişiden henüz oy veren yok`
  if (cast >= voters) return 'Herkes oy verdi'
  return `${voters} kişiden ${cast}${cast % 10 ? UNITS[cast % 10] : TENS[Math.floor(cast / 10) % 10]} oy verdi`
}

// ---------- Veto sebepleri ----------
/** Taraf dışındaki sebepler (taraf seçenekleri takım adıyla üstte, iki büyük düğme) */
export const VETO_REASONS: { id: Exclude<VetoReason, 'side_a' | 'side_b'>; label: string; hint: string }[] = [
  { id: 'balance', label: 'Lig dengesi bozuluyor', hint: 'Zaten güçlü bir takım fazla güçleniyor' },
  { id: 'injury', label: 'Sakatlık riski', hint: 'Bir taraf sakat oyuncu alıyor' },
  { id: 'tanking', label: 'Takım sezonu bıraktı', hint: 'İddiası kalmayan takım oyuncu dağıtıyor' },
  { id: 'other', label: 'Diğer', hint: 'Kendin yaz' },
]

/** Kayıtlı veto sebebinin metni; açıklama varsa sonunda. Eski oylarda sadece açıklama. */
export function vetoText(poll: Pick<Poll, 'team_a' | 'team_b'>, code: VetoReason | null | undefined, note: string | null): string {
  const label = code === 'side_a' ? `${poll.team_a.team_name} fazla kazanıyor`
    : code === 'side_b' ? `${poll.team_b.team_name} fazla kazanıyor`
    : code && code !== 'other' ? VETO_REASONS.find((r) => r.id === code)?.label ?? '' : ''
  return [label, note && `“${note}”`].filter(Boolean).join(' · ')
}

/** Veto gönderilebilir mi: düğmenin yazısı eksik olanı söyler; hazırsa null. */
export function vetoMissing(code: VetoReason | null, note: string): string | null {
  if (!code) return 'Önce sebep seç'
  return code === 'other' && !note.trim() ? 'Önce sebebini yaz' : null
}

// ---------- Lig değişimi penceresi ----------
export interface RankShift { before: number; after: number; count: number; text: string; good: boolean | null }

/** Basit görünüm: kategorilerdeki lig sırasının ortalaması, önce → sonra (küçük olan iyi). 0.2'den az fark: aynı. */
export function rankShift(rows: Pick<SnapImpactRow, 'rankBefore' | 'rankAfter'>[]): RankShift | null {
  if (!rows.length) return null
  const mean = (k: 'rankBefore' | 'rankAfter') => rows.reduce((s, r) => s + r[k], 0) / rows.length
  const before = mean('rankBefore'), after = mean('rankAfter'), d = after - before
  const good = Math.abs(d) < 0.2 ? null : d < 0
  const size = Math.abs(d) < 1 ? 'biraz' : 'belirgin şekilde'
  const text = good === null ? 'Lig sırası neredeyse aynı kalıyor' : `Lig sırası ${size} ${good ? 'iyileşiyor' : 'kötüleşiyor'}`
  return { before, after, count: rows.length, text, good }
}

export interface LeagueBar { team: string; rank: number; value: number | null; bar: number }

/** Gelişmiş görünüm: bir kategoride bütün takımlar sırayla. Çubuk uzunluğu iki listede aynı ölçekte (en iyi 100, en kötü 20). */
export function leagueBars(league: LeagueShift[], cat: Cat): { now: LeagueBar[]; after: LeagueBar[] } {
  const low = lowerIsBetter(cat)
  const all = league.flatMap((t) => [t.now[cat], t.after[cat]]).filter((v): v is number => typeof v === 'number')
  const min = Math.min(...all), max = Math.max(...all)
  const list = (key: 'now' | 'after') => league
    .map((t) => {
      const value = t[key][cat] ?? null
      const q = value === null ? 0 : max === min ? 1 : (value - min) / (max - min)
      const ahead = league.filter((o) => {
        const v = o[key][cat] ?? null
        return v !== null && (value === null || (low ? v < value - 1e-9 : v > value + 1e-9))
      }).length
      return { team: t.team, rank: ahead + 1, value, bar: value === null ? 0 : Math.round(20 + 80 * (low ? 1 - q : q)) }
    })
    .sort((x, y) => x.rank - y.rank || x.team.localeCompare(y.team, 'tr'))
  return { now: list('now'), after: list('after') }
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
