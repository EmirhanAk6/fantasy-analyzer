// İstatistik görünümü, Z-skor ve takas hesapları (saf fonksiyonlar)
import type { Cat, Player, RosterSlots } from '../api/types'

export type { RosterSlots }

/** Standart Yahoo 9 kategori (lig kategorileri bilinmiyorsa). */
export const DEFAULT_CATS: Cat[] = ['PTS', 'REB', 'AST', 'STL', 'BLK', 'FG3M', 'FG_PCT', 'FT_PCT', 'TOV']
/** Geriye uyumluluk: varsayılan kategoriler */
export const ALL_CATS = DEFAULT_CATS
export const CAT_LABEL: Record<Cat, string> = {
  PTS: 'PTS', REB: 'REB', AST: 'AST', STL: 'STL', BLK: 'BLK', FG3M: '3PM', FG_PCT: 'FG%', FT_PCT: 'FT%', TOV: 'TOV',
  FG3_PCT: '3P%', DD2: 'DD', TD3: 'TD', OREB: 'OREB', DREB: 'DREB', ATO: 'A/T', FGM: 'FGM', FTM: 'FTM',
}
export const CAT_TITLE: Partial<Record<Cat, string>> = {
  FG3_PCT: 'Üçlük yüzdesi', DD2: 'Double-double', TD3: 'Triple-double', OREB: 'Hücum ribaundu',
  DREB: 'Savunma ribaundu', ATO: 'Asist / top kaybı oranı',
}
/** Oran kategorileri: [pay, payda]. Takım değeri toplamlardan hesaplanır. */
export const RATIO: Partial<Record<Cat, [string, string]>> = {
  FG_PCT: ['FGM', 'FGA'], FT_PCT: ['FTM', 'FTA'], FG3_PCT: ['FG3M', 'FG3A'], ATO: ['AST', 'TOV'],
}
export const isRatio = (c: Cat) => c in RATIO
/** Yüzde olarak gösterilen kategoriler (A/T oran ama yüzde değil) */
export const isPct = (c: Cat) => c === 'FG_PCT' || c === 'FT_PCT' || c === 'FG3_PCT'
export const lowerIsBetter = (c: Cat) => c === 'TOV'
/** Tablolardaki sütun sırası: sayaçlar, oranlar, en sonda TOV */
const DISPLAY_ORDER: Cat[] = [
  'PTS', 'REB', 'OREB', 'DREB', 'AST', 'STL', 'BLK', 'FG3M', 'FGM', 'FTM', 'DD2', 'TD3',
  'FG_PCT', 'FT_PCT', 'FG3_PCT', 'ATO', 'TOV',
]
/** Ligin kategorileri gösterim sırasında (bilinmeyenler atılır). */
export function orderCats(cats: Cat[]): Cat[] {
  return DISPLAY_ORDER.filter((c) => cats.includes(c))
}
/** Sadece sayaç kategorileri (oranlar hariç) */
export const COUNTING_CATS: Cat[] = DEFAULT_CATS.filter((c) => !isRatio(c))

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

/** Kategori değerini gösterir: yüzde, A/T oranı (2 basamak), DD/TD maç başı 2 basamak, diğer sayaçlar fmtVal. */
export function fmtCat(v: number | null, cat: Cat, mode: StatMode): string {
  if (v === null) return '-'
  if (isPct(cat)) return `${(v * 100).toFixed(1)}%`
  if (cat === 'ATO') return v.toFixed(2)
  if ((cat === 'DD2' || cat === 'TD3') && isPerGame(mode)) return v.toFixed(2)
  return fmtVal(v, mode)
}

/** Kategori Z-skoru; son 15 gün görünümünde form Z-skoru. */
export function zOf(p: Player, cat: Cat, mode: StatMode): number {
  return num(mode === 'l15' ? p[`${cat}_Z_L15`] : p[`${cat}_Z`])
}

/** Oran kategorisi değeri (FG%, 3P% 0-1; A/T). Toplam/kalan sezon görünümünde pay/payda toplamından. */
export function pctOf(p: Player, cat: Cat, mode: StatMode): number {
  if (mode === 'avg') return num(p[cat])
  if (mode === 'l15') return num(p[`${cat}_L15`])
  const [made, att] = RATIO[cat] ?? [cat, '']
  const a = statVal(p, att, mode)
  return a > 0 ? statVal(p, made, mode) / a : 0
}

/** Oyuncunun kategori değeri (sayaç ya da oran). */
export function catVal(p: Player, cat: Cat, mode: StatMode): number {
  return isRatio(cat) ? pctOf(p, cat, mode) : statVal(p, cat, mode)
}

/** Punt edilen kategoriler hariç, ligin kategorileriyle toplam Z. */
export function currentZ(p: Player, punts: Cat[], mode: StatMode, cats: Cat[] = DEFAULT_CATS): number {
  const z = cats.filter((c) => !punts.includes(c)).reduce((s, c) => s + zOf(p, c, mode), 0)
  return Math.round(z * 100) / 100
}

/** Form trendi: (son 15 gün Z − sezon Z), punt hariç. Son 15 günde maç yoksa null. */
export function formTrend(p: Player, punts: Cat[], cats: Cat[] = DEFAULT_CATS): number | null {
  if (!p.GP_L15) return null
  return cats.filter((c) => !punts.includes(c)).reduce(
    (s, c) => s + num(p[`${c}_Z_L15`]) - num(p[`${c}_Z`]), 0,
  )
}

export const isOut = (status: string | null | undefined) => (status || '').toLowerCase().startsWith('out')

/** Bundan fazla maç kaçıracak oyuncu takımın ortalama/Z toplamına katılmaz (backend `config.LONG_INJURY_GAMES` ile aynı). */
export const LONG_INJURY_GAMES = 3

/**
 * Takım toplamlarına kimlerin katılacağı (tarayıcıda hatırlanır).
 * includeInjured: uzun süreli sakatlar da katılsın (genel anahtar).
 * overrides: oyuncu bazında elle seçim (PLAYER_ID → katılır/katılmaz); genel kuraldan önce gelir.
 */
export interface Inclusion {
  includeInjured: boolean
  overrides: Record<number, boolean>
  /** Kadro sınırı (açıksa oyuncu sayısı, kapalıysa null): fazlalık kadar en düşük Z'li katılan oyuncu toplamdan çıkar */
  rosterLimit?: number | null
  /** Kadro sınırında elle seçim (takım → bırakılacaklar / kalacaklar); sadece Takas Analizi'nin takım durumu kullanır */
  dropPicks?: Record<string, DropPick>
}

/** Kadro sınırıyla çıkacaklarda elle seçim: `drop` önce çıkar, `keep` en son; kalan yer en düşük Z'lilerle dolar. */
export interface DropPick {
  drop: number[]
  keep: number[]
}

/** Bırakılacak oyuncu seçiminde gösterilen en az aday sayısı (en düşük Z'liler) */
export const DROP_CANDIDATES = 5

export const DEFAULT_INCLUSION: Inclusion = { includeInjured: false, overrides: {}, rosterLimit: null }
export const DEFAULT_ROSTER_LIMIT = 14

/**
 * Oyuncu ligin IL yerine konabilir mi (ESPN durumu → Yahoo'nun IL durumları)?
 * Uzun süreli Out (≈ Yahoo INJ / Out For Season) → "Injured", "Out For Season" ya da "Out" izinliyse;
 * kısa süreli Out → "Out (short-term)" izinliyse; Day-To-Day → "Questionable" / "Doubtful" / "Day-To-Day" izinliyse.
 * Durum listesi okunamadıysa sadece uzun süreli sakatlar.
 */
export function ilEligible(p: Player, statuses: string[]): boolean {
  const status = String(p.INJ_STATUS || '').toLowerCase()
  const long = (Number(p.GP_MISSED_INJ) || 0) > LONG_INJURY_GAMES
  const items = statuses.map((x) => x.toLowerCase())
  const outShort = items.some((x) => x.startsWith('out') && !x.includes('season'))
  if (status === 'out' || long) {
    if (long && (!items.length || outShort || items.some((x) => x.startsWith('injured') || x.includes('out for season')))) return true
    return status === 'out' && outShort
  }
  if (status.includes('day') || status.includes('questionable') || status.includes('doubtful')) {
    return items.some((x) => x.startsWith('questionable') || x.startsWith('doubtful') || x.includes('day-to-day') || x.includes('gtd'))
  }
  return false
}

/**
 * Takımın alabileceği oyuncu sayısı: aktif yer + IL'e konabilecek oyuncu sayısı (en fazla IL yeri).
 * `active`: kullanıcının lig için girdiği sayı ya da lig ayarı. Lig ayarı (`slots`) yoksa eski kural: toplama katılmayan
 * (Σ ✗, uzun süreli sakat) her oyuncu IL gibi yer kaplamaz.
 */
export function rosterCapacity(roster: Player[], active: number, slots: RosterSlots | null, inc: Inclusion = DEFAULT_INCLUSION): number {
  if (!slots) return active + roster.filter((p) => !countsForTeam(p, inc)).length
  return active + Math.min(slots.il, roster.filter((p) => ilEligible(p, slots.il_statuses)).length)
}

/**
 * Takas sonrası kadro dengesi: kaç oyuncu bırakılmalı, kaç serbest oyuncu eklenmeli (oyuncu sayıları ve kapasiteler, `rosterCapacity`).
 * Sadece takasın getirdiği fazlalık bırakılır (13/13 aktif + boş IL'e konabilecek sakatı olan, 1 verip 2 alınca bırakmaz);
 * takastan önce zaten fazlaysa (veri / ayar farkı) o fazlalık takasa yazılmaz. Kadro küçülürse takas öncesi sayıya kadar
 * (kapasiteyi aşmadan) serbest oyuncu eklenir: zaten boş olan yerin doldurulması takasın kazancı sayılmaz.
 */
export function rosterBalance(sizeBefore: number, sizeAfter: number, capBefore: number, capAfter: number): { drops: number; adds: number } {
  const overBefore = Math.max(0, sizeBefore - capBefore), overAfter = Math.max(0, sizeAfter - capAfter)
  return { drops: Math.max(0, overAfter - overBefore), adds: Math.max(0, Math.min(sizeBefore, capAfter) - sizeAfter) }
}

/** Köprü açıklaması (kadro sınırıyla çıkan oyuncu). */
export function bridgeText(d: TeamTotals['dropped'][number]): string {
  if (!d.forPlayer || d.bridge <= 0) return `${d.player.PLAYER_NAME}: kadro sınırı, toplama katılmıyor`
  return `${d.player.PLAYER_NAME}: kadro sınırı, ${d.forPlayer.PLAYER_NAME} dönene kadar köprü (kalan sezona ~%${Math.round(d.bridge * 100)} payla katılır)`
}

/** Elle seçim yokken kural: uzun süreli sakatlar (LONG_INJURY_GAMES'ten fazla maç kaçıracaklar) katılmaz, anahtar açıksa katılır. */
export function ruleCounts(p: Player, includeInjured = false): boolean {
  return includeInjured || num(p.GP_MISSED_INJ) <= LONG_INJURY_GAMES
}

/** Oyuncu için elle seçim var mı (yoksa undefined). */
export function overrideOf(p: Player, inc: Inclusion): boolean | undefined {
  const o = inc.overrides[p.PLAYER_ID]
  return typeof o === 'boolean' ? o : undefined
}

/** Hesaba giren elle seçimler: Σ düğmesi ayarlardan kapalıysa hiçbiri (seçimler silinmez, açılınca geri gelir). */
export function activeOverrides(manualOn: boolean, overrides: Record<number, boolean>): Record<number, boolean> {
  return manualOn ? overrides : {}
}

/**
 * Oyuncu takımın maç başı toplamına ve Z'sine katılır mı? Varsayılan kural lig karşılaştırmasıyla (`services/teams.py`) aynı:
 * sadece uzun süreli sakatlar katılmaz; kısa süreli Out olanlar katılır. Elle seçim ve genel anahtar bunu değiştirir.
 */
export function countsForTeam(p: Player, inc: Inclusion = DEFAULT_INCLUSION): boolean {
  return overrideOf(p, inc) ?? ruleCounts(p, inc.includeInjured)
}

/** Oyuncu tablosunda katılma düğmesi gösterilsin mi: takımdaki sakat, katılmayan ya da elle seçilmiş oyuncular. */
export function showInclusionToggle(p: Player, inc: Inclusion = DEFAULT_INCLUSION): boolean {
  return p.FANTASY_TEAM !== FREE_AGENT && (!!p.INJ_STATUS || !countsForTeam(p, inc) || overrideOf(p, inc) !== undefined)
}

/** Oyuncunun seçimini tersine çevirir. Yeni değer kuralla aynıysa elle seçim silinir (kural değişirse onu izler). */
export function toggleOverride(inc: Inclusion, p: Player): Record<number, boolean> {
  const next = !countsForTeam(p, inc)
  const overrides = { ...inc.overrides }
  if (next === ruleCounts(p, inc.includeInjured)) delete overrides[p.PLAYER_ID]
  else overrides[p.PLAYER_ID] = next
  return overrides
}

/** Z-skora göre ısı tonu sınıfı (theme.css: teal iyi, gül kötü; açık/koyu temada ayrı tonlar). */
export function heatClass(z: number): string {
  if (z >= 1.5) return 'fp-heat fp-heat-p2'
  if (z >= 0.5) return 'fp-heat fp-heat-p1'
  if (z <= -1.5) return 'fp-heat fp-heat-n2'
  if (z <= -0.5) return 'fp-heat fp-heat-n1'
  return 'fp-heat'
}

/** Ligdeki sıraya göre renk: ilk üçte bir iyi, son üçte bir kötü, ortası yazı rengi (temaya göre). */
export function rankColor(rank: number, n: number): string {
  const third = Math.ceil(n / 3)
  if (rank <= third) return 'var(--fp-good)'
  if (rank > n - third) return 'var(--fp-bad)'
  return 'inherit'
}

// ---------- Takas ----------
export const FREE_AGENT = 'Free Agent'

/** Ligdeki fantazi takımları (Free Agent hariç), alfabetik. */
export function fantasyTeams(players: Player[]): string[] {
  return [...new Set(players.map((p) => p.FANTASY_TEAM).filter((t) => t && t !== FREE_AGENT))]
    .sort((a, b) => a.localeCompare(b, 'tr'))
}

/** Bir fantazi takımının oyuncuları, seçili görünümdeki Z-skora göre büyükten küçüğe. */
export function teamRoster(players: Player[], team: string, punts: Cat[], mode: StatMode, cats: Cat[] = DEFAULT_CATS): Player[] {
  if (!team) return []
  return players
    .filter((p) => p.FANTASY_TEAM === team)
    .sort((a, b) => currentZ(b, punts, mode, cats) - currentZ(a, punts, mode, cats))
}

/** Oyuncu grubunun kategori değeri: sayaçlarda toplam, oranlarda pay/payda toplamı (payda yoksa null). */
export function groupVal(group: Player[], cat: Cat, mode: StatMode): number | null {
  const sum = (key: string) => group.reduce((s, p) => s + statVal(p, key, mode), 0)
  const ratio = RATIO[cat]
  if (!ratio) return sum(cat)
  const att = sum(ratio[1])
  return att > 0 ? sum(ratio[0]) / att : null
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

/** Fark metni ve iyi/kötü: yüzdelerde "puan", A/T'de 2 basamak, sayaçlarda görünüme göre. */
function diffOf(cat: Cat, a: number | null, b: number | null, mode: StatMode): { diff: string; good: boolean | null } {
  if (a === null || b === null) return { diff: '-', good: null }
  const pct = isPct(cat)
  const d = pct ? (a - b) * 100 : a - b
  const eps = pct ? 0.05 : cat === 'ATO' ? 0.005 : 1e-9
  const sign = d > 0 ? '+' : ''
  const text = pct ? `${sign}${d.toFixed(1)} puan` : cat === 'ATO' ? `${sign}${d.toFixed(2)}` : `${sign}${fmtCat(d, cat, mode)}`
  return { diff: text, good: Math.abs(d) < eps ? null : lowerIsBetter(cat) ? d < 0 : d > 0 }
}

/** İki oyuncu grubunun (alınan / verilen) ligin kategorilerindeki karşılaştırması. */
export function tradeCategories(teamA: Player[], teamB: Player[], mode: StatMode, cats: Cat[] = DEFAULT_CATS): CategoryDiff[] {
  const sum = (team: Player[], key: string) => team.reduce((s, p) => s + statVal(p, key, mode), 0)
  const ordered = orderCats(cats)
  // Sayaçlar önce, oranlar sonra (eski düzen: TOV sayaçlarla birlikte)
  return [...ordered.filter((c) => !isRatio(c)), ...ordered.filter(isRatio)].map((cat) => {
    const a = groupVal(teamA, cat, mode)
    const b = groupVal(teamB, cat, mode)
    const row: CategoryDiff = { label: CAT_LABEL[cat], a: fmtCat(a, cat, mode), b: fmtCat(b, cat, mode), ...diffOf(cat, a, b, mode) }
    const ratio = RATIO[cat]
    if (ratio && isPct(cat)) {
      if (a !== null) row.subA = `${fmtVal(sum(teamA, ratio[0]), mode)}/${fmtVal(sum(teamA, ratio[1]), mode)}`
      if (b !== null) row.subB = `${fmtVal(sum(teamB, ratio[0]), mode)}/${fmtVal(sum(teamB, ratio[1]), mode)}`
    }
    return row
  })
}

// ---------- Takas sonrası takım durumu ----------
export interface TeamTotals {
  team: string
  /** Kadrodaki oyuncu sayısı (sakatlar dahil) */
  players: number
  /** Toplama katılmayan oyuncu sayısı (Σ ✗ + kadro sınırıyla çıkanlar) */
  excluded: number
  /** Kadro sınırıyla çıkan oyuncular; bridge = kalan sezona katıldığı pay (eşleştiği sakat dönene kadar) */
  dropped: { player: Player; bridge: number; forPlayer: Player | null }[]
  z: number
  /** Sayaç kategorileri toplam; oran kategorileri (FG%, 3P%, A/T) pay/payda, payda yoksa null. */
  cats: Partial<Record<Cat, number | null>>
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

/**
 * Bir fantazi takımının seçili görünümdeki kategori toplamları ve toplam Z'si.
 * Lig karşılaştırmasıyla aynı: Z, maç başı ve kalan sezon toplamları sadece katılan oyunculardan (`countsForTeam`).
 */
/**
 * Kadro sınırı: toplama katılan oyuncular (Σ ✓; Σ ✗ olanlar IL gibi yer kaplamaz) sınırı aşıyorsa fazlalık kadar en düşük Z'liler çıkar.
 * Elle seçim (`inc.dropPicks`) varsa önce seçilenler çıkar, "kalsın" denenler en sona kalır.
 * Çıkan her oyuncu "köprü": bir sakatla eşleşir ve kalan sezona sadece o sakatın kaçıracağı maç payı kadar katılır
 * (GP_MISSED_INJ / GP_REMAINING). Sakat döndükçe önce en zayıf oyuncu bırakılır: çıkanların en iyisi en geç dönecek sakatla
 * eşleşir; sakat sayısı yetmezse en zayıflar hiç katılmaz.
 */
export function applyRosterLimit(
  roster: Player[], inc: Inclusion, punts: Cat[], cats: Cat[] = DEFAULT_CATS,
): { counted: Player[]; dropped: TeamTotals['dropped'] } {
  // Σ ✗ oyuncular sınırda yer kaplamaz (Yahoo'daki IL gibi); sınır sadece toplama katılanlara uygulanır
  const counted = roster.filter((p) => countsForTeam(p, inc))
  const limit = inc.rosterLimit
  if (!limit || counted.length <= limit) return { counted, dropped: [] }
  const excess = counted.length - limit
  const z = (p: Player) => currentZ(p, punts, 'avg', cats)
  const pick = inc.dropPicks?.[roster[0].FANTASY_TEAM]
  const order = (p: Player) => (pick?.drop.includes(p.PLAYER_ID) ? 0 : pick?.keep.includes(p.PLAYER_ID) ? 2 : 1)
  const out = [...counted].sort((a, b) => order(a) - order(b) || z(a) - z(b)).slice(0, excess).sort((a, b) => z(a) - z(b))
  const outIds0 = new Set(out.map((p) => p.PLAYER_ID))
  // Köprü: toplama katılan (Σ ✓) sakatlarla eşleşir; Σ ✗ sakat zaten dönüşte de sayılmıyor
  const injured = counted.filter((p) => num(p.GP_MISSED_INJ) > 0 && !outIds0.has(p.PLAYER_ID))
    .sort((a, b) => num(b.GP_MISSED_INJ) - num(a.GP_MISSED_INJ))
  const dropped = out.map((p, i) => {
    const inj = injured[out.length - 1 - i] ?? null
    const bridge = inj ? Math.min(1, num(inj.GP_MISSED_INJ) / Math.max(num(inj.GP_REMAINING), 1)) : 0
    return { player: p, bridge, forPlayer: inj }
  })
  const outIds = new Set(out.map((p) => p.PLAYER_ID))
  return { counted: counted.filter((p) => !outIds.has(p.PLAYER_ID)), dropped }
}

/** Bırakılacak oyuncu adayları: toplama katılanlardan en düşük Z'liler (en az 5, çıkacak sayının 2 fazlası) + şu an çıkanlar. */
export function dropCandidates(roster: Player[], dropped: Player[], inc: Inclusion, punts: Cat[], cats: Cat[] = DEFAULT_CATS): Player[] {
  const z = (p: Player) => currentZ(p, punts, 'avg', cats)
  const sorted = roster.filter((p) => countsForTeam(p, inc)).sort((a, b) => z(a) - z(b))
  const out = new Set(dropped.map((p) => p.PLAYER_ID))
  const n = Math.max(DROP_CANDIDATES, dropped.length + 2)
  return sorted.filter((p, i) => i < n || out.has(p.PLAYER_ID))
}

/**
 * Adaya basılınca yeni seçim. Çıkan oyuncu "kalsın" olur (yerine sıradaki en düşük Z'li çıkar); kalan oyuncu "çıksın" olur
 * (elle seçilmemiş çıkanların en iyisi geri gelir). Sayı hep `count` kalır: fazla seçimde en eski seçim düşer.
 */
export function toggleDrop(pick: DropPick | undefined, id: number, dropped: number[], candidates: number[]): DropPick {
  const count = dropped.length
  const last = (xs: number[], n: number) => (n > 0 ? xs.slice(-n) : [])
  // Takas değişince listede olmayan eski seçimler sayıyı doldurmasın
  const drop = (pick?.drop ?? []).filter((x) => x !== id && candidates.includes(x))
  const keep = (pick?.keep ?? []).filter((x) => x !== id && candidates.includes(x))
  return dropped.includes(id)
    ? { drop, keep: last([...keep, id], candidates.length - count) }
    : { drop: last([...drop, id], count), keep }
}

/** Ağırlıklı grup değeri (köprü oyuncular kalan sezona payları kadar katılır). */
function weightedGroupVal(group: [Player, number][], cat: Cat, mode: StatMode): number | null {
  const sum = (key: string) => group.reduce((s, [p, w]) => s + statVal(p, key, mode) * w, 0)
  const ratio = RATIO[cat]
  if (!ratio) return sum(cat)
  const att = sum(ratio[1])
  return att > 0 ? sum(ratio[0]) / att : null
}

export function teamTotals(
  players: Player[], team: string, punts: Cat[], mode: StatMode, leagueCats: Cat[] = DEFAULT_CATS,
  inc: Inclusion = DEFAULT_INCLUSION,
): TeamTotals {
  const roster = players.filter((p) => p.FANTASY_TEAM === team)
  // Maç başı ve kalan sezon aynı seçimle: katılmayan oyuncu (Σ ✗) ikisinden de çıkar; kadro sınırıyla çıkan ROS'a köprü payı kadar
  const { counted, dropped } = applyRosterLimit(roster, inc, punts, leagueCats)
  const group: [Player, number][] = counted.map((p) => [p, 1])
  if (mode === 'ros') for (const d of dropped) if (d.bridge > 0) group.push([d.player, d.bridge])
  const cats: Partial<Record<Cat, number | null>> = {}
  for (const c of leagueCats) cats[c] = weightedGroupVal(group, c, mode)
  const z = Math.round(counted.reduce((s, p) => s + currentZ(p, punts, mode, leagueCats), 0) * 100) / 100
  return { team, players: roster.length, excluded: roster.length - counted.length, dropped, z, cats }
}

/** Ligdeki sıra (1 = en iyi). TOV'da az olan iyidir; değeri olmayan takım en sona. */
export function leagueRank(all: TeamTotals[], team: string, key: Cat | 'Z'): number {
  const val = (t: TeamTotals) => (key === 'Z' ? t.z : t.cats[key] ?? null)
  const me = all.find((t) => t.team === team)
  if (!me) return 0
  const v = val(me)
  if (v === null) return all.length
  const better = all.filter((t) => {
    const o = val(t)
    return o !== null && (key !== 'Z' && lowerIsBetter(key) ? o < v - 1e-9 : o > v + 1e-9)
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
  /** Farkın kadro sınırından gelen kısmı (çıkan/geri gelen oyuncular, köprü payları); yoksa null */
  limitEffect: string | null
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
  /** Takas yüzünden kadro sınırıyla değişenler: artık sayılmayanlar ve tekrar sayılanlar (kadroda kalanlar) */
  limitChanges: { nowDropped: Player[]; restored: Player[] }
  /** counted: takım toplamına katılıyor mu (Σ ✓ ve kadro sınırıyla çıkmadı); dropped: kadro sınırıyla çıktıysa köprü bilgisi */
  roster: { player: Player; incoming: boolean; counted: boolean; dropped: TeamTotals['dropped'][number] | null }[]
  outgoing: Player[]
}

/** Takas öncesi/sonrası takım durumu: kategori toplamları, lig sıraları ve yeni kadro. */
export function tradeImpact(
  players: Player[], receive: number[], give: number[], myTeam: string, otherTeam: string, punts: Cat[], mode: StatMode,
  giveTo: Record<number, string> = {}, cats: Cat[] = DEFAULT_CATS, inc: Inclusion = DEFAULT_INCLUSION,
): TeamImpact[] {
  const after = applyTrade(players, receive, give, myTeam, otherTeam, giveTo)
  const teams = fantasyTeams(players)
  const allBefore = teams.map((t) => teamTotals(players, t, punts, mode, cats, inc))
  const allAfter = teams.map((t) => teamTotals(after, t, punts, mode, cats, inc))
  // Kadro sınırı olmadan: farkın ne kadarının takastan, ne kadarının sınırdan geldiğini ayırmak için
  const noLimit = { ...inc, rosterLimit: null }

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
    // Sınırla çıkanlar ve köprü payları takastan önce ve sonra aynıysa sınırın farka etkisi yok
    // (oranlarda ayrıştırma kalıntısı göstermemek için hiç hesaplanmaz)
    const key = (t: TeamTotals) => t.dropped.map((d) => `${d.player.PLAYER_ID}:${d.bridge.toFixed(4)}`).sort().join()
    const limited = inc.rosterLimit && (b.dropped.length > 0 || a.dropped.length > 0) && key(b) !== key(a)
    const bN = limited ? teamTotals(players, team, punts, mode, cats, noLimit) : b
    const aN = limited ? teamTotals(after, team, punts, mode, cats, noLimit) : a
    const rows: ImpactRow[] = orderCats(cats).map((cat) => {
      const vb = b.cats[cat] ?? null, va = a.cats[cat] ?? null
      let limitEffect: string | null = null
      if (limited && va !== null && vb !== null) {
        const vbN = bN.cats[cat] ?? null, vaN = aN.cats[cat] ?? null
        if (vbN !== null && vaN !== null) {
          const effect = diffOf(cat, (va - vb) - (vaN - vbN), 0, mode)
          if (effect.good !== null) limitEffect = effect.diff
        }
      }
      return {
        cat, label: CAT_LABEL[cat],
        before: fmtCat(vb, cat, mode),
        after: fmtCat(va, cat, mode),
        ...diffOf(cat, va, vb, mode), limitEffect, punted: punts.includes(cat),
        rankBefore: leagueRank(allBefore, team, cat),
        rankAfter: leagueRank(allAfter, team, cat),
      }
    })
    const beforeIds = new Set(players.filter((p) => p.FANTASY_TEAM === team).map((p) => p.PLAYER_ID))
    const droppedAfter = new Map(a.dropped.map((d) => [d.player.PLAYER_ID, d]))
    const roster = teamRoster(after, team, punts, mode, cats).map((p) => ({
      player: p, incoming: !beforeIds.has(p.PLAYER_ID),
      counted: countsForTeam(p, inc) && !droppedAfter.has(p.PLAYER_ID), dropped: droppedAfter.get(p.PLAYER_ID) ?? null,
    }))
    const afterIds = new Set(roster.map((r) => r.player.PLAYER_ID))
    const outgoing = players.filter((p) => beforeIds.has(p.PLAYER_ID) && !afterIds.has(p.PLAYER_ID))
    const droppedBefore = new Set(b.dropped.map((d) => d.player.PLAYER_ID))
    const limitChanges = {
      nowDropped: a.dropped.map((d) => d.player).filter((p) => !droppedBefore.has(p.PLAYER_ID)),
      restored: b.dropped.map((d) => d.player).filter((p) => afterIds.has(p.PLAYER_ID) && !droppedAfter.has(p.PLAYER_ID)),
    }
    return {
      team, leagueSize: teams.length, before: b, after: a,
      zRankBefore: leagueRank(allBefore, team, 'Z'), zRankAfter: leagueRank(allAfter, team, 'Z'),
      rows, limitChanges, roster, outgoing,
    }
  })
}

// ---------- Beklenen ortalama (bu sezon az maçlı oyuncu) ----------

/** Ortalaması geçen sezonla harmanlanmış mı (bu sezon 5 maçtan az). Eski yayın verisinde alan yoksa hayır. */
export const isExpected = (p: Player) => typeof p.EXP_W === 'number' && p.EXP_W < 1

/** Bu sezonun ham maç başı değeri: harmanlanmışsa <KAT>_RAW, değilse tablodaki değer. */
export function rawVal(p: Player, cat: string): number | null {
  const raw = p[`${cat}_RAW`]
  if (typeof raw === 'number') return raw
  const v = p[cat]
  return typeof v === 'number' ? v : null
}

/** Rozet açıklaması: bu sezonun ve geçen sezonun payı. */
export function expectedTitle(p: Player): string {
  if (!isExpected(p)) return ''
  const w = Math.round((p.EXP_W as number) * 100)
  return `Bu sezon ${p.GP} maç: ortalama %${w} bu sezon + %${100 - w} geçen sezon (${p.PREV_GP ?? 0} maç)`
}

// ---------- Lig karşılaştırması (arayüzde, seçimlerle) ----------

/** Bir takımın kategori değerleri, takastan önce ve sonra */
export interface LeagueShift {
  team: string
  now: Partial<Record<Cat, number | null>>
  after: Partial<Record<Cat, number | null>>
}

/** Takasın bütün lige etkisi: her takımın maç başı kategori toplamları, önce ve sonra (oylamanın Gelişmiş lig tablosu). */
export function leagueShift(
  players: Player[], receive: number[], give: number[], myTeam: string, otherTeam: string,
  giveTo: Record<number, string> = {}, cats: Cat[] = DEFAULT_CATS, inc: Inclusion = DEFAULT_INCLUSION,
): LeagueShift[] {
  const after = applyTrade(players, receive, give, myTeam, otherTeam, giveTo)
  return fantasyTeams(players).map((team) => ({
    team,
    now: teamTotals(players, team, [], 'avg', cats, inc).cats,
    after: teamTotals(after, team, [], 'avg', cats, inc).cats,
  }))
}

export interface LeagueRow {
  team: string
  /** Toplama katılan oyuncu sayısı */
  players: number
  /** Toplam Z (maç başı Z'lerden, punt hariç) */
  z: number
  cats: Partial<Record<Cat, number | null>>
  ranks: Partial<Record<Cat, number>>
  /** Ortalamaya katılmayan oyuncu ID'leri */
  excludedIds: number[]
  /** Katılan oyuncuların kalan sezon beklenen maç toplamı (köprüler payları kadar) */
  gpRos: number
  /** Kadro sınırıyla çıkanlar */
  dropped: TeamTotals['dropped']
}

/** Lig tablosu satırları: teamTotals ile (takas hesabıyla aynı kural ve seçimler). Z'ye göre sıralı. */
export function leagueRows(
  players: Player[], teams: string[], punts: Cat[], mode: 'avg' | 'ros', cats: Cat[] = DEFAULT_CATS,
  inc: Inclusion = DEFAULT_INCLUSION,
): LeagueRow[] {
  const all = teams.map((t) => teamTotals(players, t, punts, mode, cats, inc))
  const zs = new Map(teams.map((t) => [t, teamTotals(players, t, punts, 'avg', cats, inc).z]))
  return all.map((t) => {
    const roster = players.filter((p) => p.FANTASY_TEAM === t.team)
    const droppedIds = new Set(t.dropped.map((d) => d.player.PLAYER_ID))
    const gpRos = roster.filter((p) => countsForTeam(p, inc) && !droppedIds.has(p.PLAYER_ID)).reduce((sum, p) => sum + num(p.GP_ROS), 0)
      + t.dropped.reduce((sum, d) => sum + num(d.player.GP_ROS) * d.bridge, 0)
    const ranks: Partial<Record<Cat, number>> = {}
    for (const c of cats) ranks[c] = leagueRank(all, t.team, c)
    return {
      team: t.team, players: t.players - t.excluded, z: zs.get(t.team) ?? 0, cats: t.cats, ranks,
      excludedIds: roster.filter((p) => !countsForTeam(p, inc) || droppedIds.has(p.PLAYER_ID)).map((p) => p.PLAYER_ID), gpRos,
      dropped: t.dropped,
    }
  }).sort((a, b) => b.z - a.z)
}

/** Takasın A/B tarafından takım toplamına katılanlar (Σ ✗ olanlar karşılaştırmaya girmez). */
export function countedOnly(players: Player[], inc: Inclusion = DEFAULT_INCLUSION): Player[] {
  return players.filter((p) => countsForTeam(p, inc))
}

// ---------- Oynama oranı dökümü ----------

const pct = (v: unknown) => `%${Math.round(num(v) * 100)}`

/** Oyuncu penceresindeki kısa döküm; model verisi yoksa (eski yayın / yedek yöntem) sadece oran. */
export function availabilitySummary(p: Player): string | null {
  if (typeof p.AVAILABILITY !== 'number') return null
  const total = `tahmini oynama oranı ${pct(p.AVAILABILITY)}`
  if (typeof p.AV_HIST_TEAM_GP !== 'number') return total
  const parts = [
    p.AV_HIST_TEAM_GP ? `Son 2 sezon ${p.AV_HIST_GP}/${p.AV_HIST_TEAM_GP} maç` : 'Son 2 sezonda maç yok (lig ortalaması)',
  ]
  if (num(p.AV_SERIOUS_N) > 0) parts.push(`yok sayılan ciddi seri: ${p.AV_SERIOUS_N} (${p.AV_SERIOUS_GP} maç)`)
  parts.push(`back-to-back 2. gece ${pct(p.AV_B2B)}`, `diğer maçlar ${pct(p.AV_OTHER)}`, `sezon sonu ${pct(p.AV_END)}`, total)
  return parts.join(' · ')
}
