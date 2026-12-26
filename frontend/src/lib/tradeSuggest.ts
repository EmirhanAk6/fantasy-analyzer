// Takas önerileri (saf fonksiyonlar): seçilen takım için, kullanıcının kategori ağırlıklarıyla en çok fayda sağlayan
// ve karşı takımın (otomatik ihtiyacına göre) makul ölçüde kabul edebileceği 1-1, 1-2, 2-1, 2-2 takaslar.
// Değerlendirme takımların kategori ortalamalarıyla (görünüme göre maç başı / son 15 gün / kalan sezon toplamı):
// kazanç = Σ ağırlık × lig sırasındaki yükseliş. Z-skor kullanılmaz.
// Takas iki taraf için de kazançlı olmalı: rakip kendi ihtiyacına göre sıra kazanır ve oyuncuların genel değeri dengeli olur
// (rakip, aldığı paketin değeri verdiğinden belirgin düşükse kabul etmez). Sıralama: iki tarafın kazancından küçük olanı.
// Tasarım: proje dokümanı "Takas Öneri Sistemi".
import type { Cat, Player } from '../api/types'
import {
  catVal, countsForTeam, DEFAULT_CATS, DEFAULT_INCLUSION, fantasyTeams, fmtVal, FREE_AGENT, groupVal, isPct, LONG_INJURY_GAMES, lowerIsBetter, overrideOf,
  RATIO, rosterBalance, rosterCapacity, statVal, teamTotals, zOf, type Inclusion, type RosterSlots, type StatMode,
} from './stats'

/** Öneri hesabında kullanılabilen görünümler (toplam görünümü takas için anlamsız) */
export type SuggestMode = 'avg' | 'l15' | 'ros'
export const SUGGEST_MODES: { id: SuggestMode; label: string }[] = [
  { id: 'avg', label: 'Maç Başı' },
  { id: 'l15', label: 'Son 15 Gün' },
  { id: 'ros', label: 'Kalan Sezon (Tahmin)' },
]

export type Weights = Partial<Record<Cat, number>>

/**
 * Değer dengesi: rakip takasta en fazla bu kadar oyuncu değeri kaybedebilir (kaydırıcı 0–3).
 * Oyuncu değeri = ligin kategorilerinde Z toplamı (oyuncu sıralamalarındaki değer); pakette sadece serbest oyuncu seviyesinin üstü sayılır.
 */
export const DEFAULT_VALUE_MARGIN = 0.5
export const MAX_VALUE_MARGIN = 3
/** Serbest oyuncu seviyesi: en iyi serbest oyuncuların bu sıradakinin değeri (5.) — bunun altı takasta değer taşımaz */
const REPLACEMENT_RANK = 5
/** Yıldız ağırlığı: seviye üstü değerin üssü (1 = düz toplam) */
const STAR_POWER = 1.5
/** Rakip kategori ortalamalarında en fazla bu kadar (+ değer dengesi sınırı) puan kaybedebilir (değer dengesi tutsa bile) */
const OPP_CAT_GUARD = 1
/** Bir tarafın takasta verebileceği en fazla oyuncu */
export const MAX_SIDE = 3
/** 3'lü kombinasyonlara girecek en değerli oyuncu sayısı (takım başına) */
const TRIPLE_POOL = 6
/** İki serbest oyuncu eklenecekse denenecek en iyi serbest oyuncu sayısı */
const FA_PAIR_POOL = 5
/** Takas tipleri (ver-al): 1-1 ... 3-3 */
export const TRADE_SIZES: string[] = [1, 2, 3].flatMap((g) => [1, 2, 3].map((r) => `${g}-${r}`))
export const sizeOf = (s: { give: unknown[]; get: unknown[] }) => `${s.give.length}-${s.get.length}`
/** Kategori önceliği (3 seviye): öncelikli kategorideki bir sıra 2 puan, normalde 1, punt'ta 0 */
export type Priority = 'high' | 'normal' | 'punt'
export const PRIORITY_WEIGHT: Record<Priority, number> = { high: 2, normal: 1, punt: 0 }
export const PRIORITIES: { id: Priority; label: string }[] = [
  { id: 'high', label: 'Öncelikli' }, { id: 'normal', label: 'Normal' }, { id: 'punt', label: 'Punt' },
]
export type Priorities = Partial<Record<Cat, Priority>>
/** 2'li kombinasyonlara girecek en değerli oyuncu sayısı (takım başına) */
export const PAIR_POOL = 8
/** 2-1 takaslarda denenecek en iyi serbest oyuncu sayısı */
const FA_POOL = 8
/** Kadro artınca bırakılmak üzere denenecek en zayıf oyuncu sayısı */
const DROP_POOL = 6
/** Bir oyuncu en fazla bu kadar öneride görünür */
const MAX_PER_PLAYER = 3
/**
 * Kabul ihtimali: asıl rakibin değer farkı (aldığı − verdiği), biraz da rakibin kategori puanı; tahmin, %5–95.
 * Değer eşit, kategori 0 → ~%55; rakip 1 değer kaybediyor → ~%34; 2 → ~%17; 1 değer kazanıyor → ~%75.
 */
const ACCEPT_VALUE_W = 0.9
const ACCEPT_GAIN_W = 0.3
const ACCEPT_OFFSET = -0.2
const MAX_AUTO_PUNTS = 2
/** Bundan küçük puan öneri sayılmaz (ligin tipik takım farkının onda biri): ortalamadaki kırıntı iyileşmeler kazanç sayılmaz */
const MIN_GAIN = 0.1

/** Standart 9-cat başlangıç slotları: PG, SG, G → G; SF, PF, F → F; C, C; Util × 2 (U) */
export const STARTING_SLOTS = ['G', 'G', 'G', 'F', 'F', 'F', 'C', 'C', 'U', 'U'] as const

// ---------- Pozisyon ----------

/** NBA pozisyonu ("G", "F-C", "Guard-Forward") → uygun slot harfleri. Bilinmiyorsa sadece Util. */
const posCache = new WeakMap<Player, Set<string>>()
export function positionsOf(p: Player): Set<string> {
  const cached = posCache.get(p)
  if (cached) return cached
  const out = new Set<string>()
  for (const part of String(p.POSITION || '').toUpperCase().split(/[-/ ,]+/)) {
    const ch = part.charAt(0)
    if (ch === 'G' || ch === 'F' || ch === 'C') out.add(ch)
  }
  posCache.set(p, out)
  return out
}

/** Kadronun doldurabildiği başlangıç slotu sayısı (en büyük eşleştirme). */
export function filledSlots(roster: Player[]): number {
  const pos = roster.map(positionsOf)
  const slotOwner: number[] = STARTING_SLOTS.map(() => -1)
  const fits = (pi: number, si: number) => STARTING_SLOTS[si] === 'U' || pos[pi].has(STARTING_SLOTS[si])
  const tryAssign = (pi: number, seen: boolean[]): boolean => {
    for (let si = 0; si < STARTING_SLOTS.length; si++) {
      if (seen[si] || !fits(pi, si)) continue
      seen[si] = true
      if (slotOwner[si] === -1 || tryAssign(slotOwner[si], seen)) {
        slotOwner[si] = pi
        return true
      }
    }
    return false
  }
  let n = 0
  for (let pi = 0; pi < roster.length && n < STARTING_SLOTS.length; pi++) {
    if (tryAssign(pi, STARTING_SLOTS.map(() => false))) n++
  }
  return n
}

// ---------- Takım ortalamaları ----------

/** Hesapta kullanılan sayaç anahtarları: sayaç kategorileri + oranların pay/paydası */
function statKeys(cats: Cat[]): string[] {
  const keys = new Set<string>()
  for (const c of cats) (RATIO[c] ?? [c]).forEach((k) => keys.add(k))
  return [...keys]
}

function makeVec(p: Player, keys: string[], mode: SuggestMode, inc: Inclusion): Float64Array {
  const v = new Float64Array(keys.length)
  // Toplama katılmayan (uzun süreli sakat / Σ ✗) oyuncu takım değerine katkı yapmaz (lig tablosuyla aynı kural)
  if (!countsForTeam(p, inc)) return v
  keys.forEach((k, i) => { v[i] = statVal(p, k, mode) })
  return v
}

/** Kategori değerleri; oranlarda payda yoksa NaN (en kötü sayılır) */
function catValues(sums: Float64Array, catIdx: [number, number][], out = new Float64Array(catIdx.length)): Float64Array {
  for (let i = 0; i < catIdx.length; i++) {
    const [a, b] = catIdx[i]
    out[i] = b === -1 ? sums[a] : sums[b] > 0 ? sums[a] / sums[b] : NaN
  }
  return out
}

const EPS = 1e-9
/** a, b'den iyi mi (TOV'da az olan iyi; NaN hep en kötü) */
function better(a: number, b: number, sign: number): boolean {
  if (Number.isNaN(a)) return false
  if (Number.isNaN(b)) return true
  return sign * (a - b) > EPS
}

/** Lig sırası (1 = en iyi): kendisinden iyi takım sayısı + 1 */
function rankAmong(v: number, i: number, others: Float64Array[], sign: number): number {
  let r = 1
  for (const o of others) if (better(o[i], v, sign)) r++
  return r
}

// ---------- Otomatik ağırlık ve punt ----------

/** Kategorilerin öncelik seviyesi: kullanıcının seçimi, yoksa otomatik (otomatik punt'lar punt, diğerleri normal) */
export function resolvePriorities(cats: Cat[], autoPuntCats: Cat[], chosen?: Priorities): Record<string, Priority> {
  const out: Record<string, Priority> = {}
  for (const c of cats) out[c] = chosen?.[c] ?? (autoPuntCats.includes(c) ? 'punt' : 'normal')
  return out
}

/** Öncelik seviyelerinden hesapta kullanılan ağırlıklar (2 / 1 / 0) */
export function priorityWeights(priorities: Record<string, Priority>): Weights {
  const w: Weights = {}
  for (const [c, p] of Object.entries(priorities)) w[c as Cat] = PRIORITY_WEIGHT[p]
  return w
}

export interface TeamNeeds {
  /** Kategori → ligdeki sıra (1 = en iyi) */
  ranks: Partial<Record<Cat, number>>
  /** Kategori → takımın değeri (ortalama / oran / kalan sezon toplamı) */
  values: Partial<Record<Cat, number | null>>
  /** Otomatik ağırlıklar: punt'lar 0, diğerleri 1 */
  weights: Weights
  punts: Cat[]
}

interface League {
  cats: Cat[]
  sign: number[]
  /** Takımların takas öncesi kategori değerleri */
  vals: Float64Array[]
  /** Kategori başına takım değerlerinin ortalaması ve yayılımı (std) */
  mean: number[]
  spread: number[]
}

/**
 * Otomatik punt: son 2 sıradaysa ve bir üstteki takımdan, lig takımları arasındaki yayılımın (std) 1 katından fazla gerideyse.
 * En fazla 2 kategori (fark en büyük olanlar). 4'ten az takımlı ligde punt yok.
 */
function autoPunts(L: League, me: number): Cat[] {
  const n = L.vals.length
  if (n < 4) return []
  const found: [Cat, number][] = []
  L.cats.forEach((c, i) => {
    const mine = L.vals[me][i]
    const others = L.vals.filter((_, t) => t !== me)
    if (rankAmong(mine, i, others, L.sign[i]) < n - 1) return
    const above = others.map((o) => o[i]).filter((v) => better(v, mine, L.sign[i]))
    if (!above.length || Number.isNaN(mine)) return
    const next = L.sign[i] > 0 ? Math.min(...above) : Math.max(...above)
    const gap = Math.abs(next - mine) / L.spread[i]
    if (gap > 1) found.push([c, gap])
  })
  return found.sort((a, b) => b[1] - a[1]).slice(0, MAX_AUTO_PUNTS).map(([c]) => c)
}

/** Takımın otomatik punt'ları (maç başı takım değerlerinden); takas önerisi dışındaki sayfalar için. */
export function teamPunts(players: Player[], team: string, cats: Cat[], inc: Inclusion = DEFAULT_INCLUSION): Cat[] {
  const teams = fantasyTeams(players)
  const me = teams.indexOf(team)
  if (me < 0) return []
  const vals = teams.map((t) => { const v = teamTotals(players, t, [], 'avg', cats, inc).cats; return Float64Array.from(cats, (c) => v[c] ?? NaN) })
  const mean: number[] = [], spread: number[] = []
  cats.forEach((_, i) => {
    const xs = vals.map((v) => v[i]).filter((v) => !Number.isNaN(v))
    const m = xs.reduce((s, x) => s + x, 0) / Math.max(xs.length, 1)
    mean.push(m)
    spread.push(Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(xs.length, 1)) || 1)
  })
  return autoPunts({ cats, sign: cats.map((c) => (lowerIsBetter(c) ? -1 : 1)), vals, mean, spread }, me)
}

function needsOf(L: League, me: number): TeamNeeds {
  const punts = autoPunts(L, me)
  const ranks: TeamNeeds['ranks'] = {}, values: TeamNeeds['values'] = {}, weights: Weights = {}
  const others = L.vals.filter((_, t) => t !== me)
  L.cats.forEach((c, i) => {
    const v = L.vals[me][i]
    const r = rankAmong(v, i, others, L.sign[i])
    ranks[c] = r
    values[c] = Number.isNaN(v) ? null : v
    weights[c] = punts.includes(c) ? 0 : 1
  })
  return { ranks, values, weights, punts }
}

// ---------- Oyuncu değeri (takas dengesi) ----------

/**
 * Oyuncunun takas değeri: ligin kategorilerinde Z toplamı (oyuncu sıralamalarındaki değer; son 15 gün görünümünde form Z'si).
 * Kalan sezon görünümünde oynayacağı maç payıyla çarpılır (GP_ROS / kalan maç): çok maç kaçıracak oyuncu daha az değerlidir.
 * Punt'a bakılmaz: rakibin gözünden genel değer.
 */
export function tradeValue(p: Player, cats: Cat[], mode: SuggestMode): number {
  const z = cats.reduce((s, c) => s + zOf(p, c, mode === 'l15' ? 'l15' : 'avg'), 0)
  if (mode !== 'ros') return z
  const rem = Number(p.GP_REMAINING) || 0
  const share = rem > 0 ? Math.min(1, Math.max(0, (Number(p.GP_ROS) || 0) / rem)) : 1
  return z * share
}

/** Serbest oyuncu seviyesi: en iyi serbest oyuncuların REPLACEMENT_RANK. sıradakinin değeri (serbest oyuncu yoksa 0) */
export function replacementLevel(freeAgentValues: number[]): number {
  if (!freeAgentValues.length) return 0
  const sorted = [...freeAgentValues].sort((a, b) => b - a)
  return sorted[Math.min(REPLACEMENT_RANK, sorted.length) - 1]
}

/**
 * Paket değeri: her oyuncunun serbest oyuncu seviyesinin üstünde kalan değeri, yıldız ağırlığıyla (üs STAR_POWER) toplanır.
 * Tek bir üst düzey oyuncu, toplamı aynı birkaç oyuncudan değerlidir (ör. 10 → 31.6, iki 5 → 22.4): yıldızın yeri doldurulamaz,
 * çok oyuncu alan da kadrodan oyuncu bırakmak zorunda kalır.
 */
export const packageValueOf = (values: number[], replacement: number) =>
  values.reduce((s, v) => s + Math.max(0, v - replacement) ** STAR_POWER, 0)

// ---------- Öneriler ----------

export interface SuggestOptions {
  mode: SuggestMode
  cats?: Cat[]
  inclusion?: Inclusion
  /** Kullanıcının ağırlıkları (yoksa otomatik) */
  weights?: Weights
  /** Değer dengesi: rakip takasta en fazla bu kadar oyuncu değeri (serbest oyuncu seviyesi üstü Z) kaybedebilir */
  valueMargin?: number
  /** Verilmeyecek oyuncular */
  untouchable?: number[]
  /** Takaslamak istediğim oyuncular: seçildiyse her öneride en az biri verilir (bırakılmaz; oyuncu başına öneri sınırına takılmaz) */
  mustGive?: number[]
  /** Sadece bu rakiple ('' = hepsi) */
  opponent?: string
  /** Sadece bu takas tipleri ('2-1' = 2 ver 1 al); boş ya da yoksa hepsi, karışık */
  sizes?: string[]
  /** Kullanıcının kapattığı öneriler (`tradeKey`): listeye girmez, yerine sıradaki gelir */
  hidden?: string[]
  /**
   * Ligin aktif kadro yeri (başlangıç + BN; kullanıcının girdiği sayı ya da lig ayarı). Takas sonrası kadro kapasiteyi
   * (aktif yer + IL'e konabilecek oyuncular, `rosterCapacity`) aşarsa fazlası bırakılır; boş yeri olan takım bırakmadan alır.
   * Yoksa eski davranış: kadrosu artan takım fark kadar bırakır.
   */
  rosterSize?: number | null
  /** Ligin kadro yerleri (Yahoo lig ayarı): IL yeri sayısı ve IL'e konabilen durumlar; yoksa toplama katılmayanlar IL sayılır */
  rosterSlots?: RosterSlots | null
  /** Punt'lar (lig tablosundaki seçim): "Kadro sınırı uygula" açıkken sınırla çıkacak oyuncuyu seçmek için (Z sırası) */
  punts?: Cat[]
  limit?: number
}

/** Bir takımın kategorideki değişimi: değer (ortalama / oran / toplam) ve lig sırası */
export interface CatChange {
  before: number | null; after: number | null; rankBefore: number; rankAfter: number
  /** Kategori puanı: ortalama değişimi / ligdeki takımlar arası tipik fark × öncelik (punt'ta 0) */
  score: number
}

export interface Suggestion {
  key: string
  opponent: string
  give: Player[]
  get: Player[]
  /** Kadro dengesi: kadro yerini aşan takım fazlası kadar en zayıflarını bırakır, kadrosu azalan en iyi uygun serbest oyuncuları ekler */
  myDrops: Player[]
  myAdds: Player[]
  oppDrops: Player[]
  oppAdds: Player[]
  /** Puan: Σ öncelik × ortalama değişimi / ligdeki takımlar arası tipik fark (std) */
  gainMe: number
  /** Rakibin puanı (kendi otomatik öncelikleriyle, aynı hesap): bilgi için, öneri şartı değil */
  gainOpp: number
  /** Sıralama ölçütü (= benim puanım) */
  balance: number
  /** Paket değerleri (serbest oyuncu seviyesi üstü Z toplamı): verdiğim / aldığım */
  valueGive: number
  valueGet: number
  /** Rakibin değer farkı: aldığı − verdiği paket değeri (serbest oyuncu eklemesi/bırakma sayılmaz); kabulü asıl bu belirler */
  valueDelta: number
  /** Oyuncuların takas değeri (Z toplamı; takastaki, bırakılan ve eklenen oyuncular) */
  playerValues: Record<number, number>
  acceptProb: number
  changesMe: Partial<Record<Cat, CatChange>>
  changesOpp: Partial<Record<Cat, CatChange>>
  /** Ağırlıkla en çok iyileşen kategoriler (en fazla 2) */
  why: Cat[]
}

export interface SuggestResult {
  team: string
  teams: string[]
  cats: Cat[]
  needs: TeamNeeds
  weights: Weights
  /** Değerlendirilen aday sayısı */
  evaluated: number
  items: Suggestion[]
  /** Uzun süre sakat olduğu için takasa hiç katılmayan kadro oyuncuları (verilmez, alınmaz, bırakılmaz) */
  injuredOut: Player[]
  /** Kapatılan önerilerden bu ayarlarla yine çıkacak olanların sayısı (gösterilmedi) */
  hiddenCount: number
  /** Serbest oyuncu seviyesi (değer): paket değerinde bunun üstü sayılır */
  replacement: number
  /** Takaslamak istenen ve takasa katılabilen oyuncular (kadroda, dokunulmaz ve uzun süre sakat değil) */
  mustGive: Player[]
}

/**
 * Takasa katılmaz: LONG_INJURY_GAMES'ten fazla maç kaçıracak sakat (ör. sezonu kapatan). Ortalaması kâğıt üstünde iyi ama sahaya çıkmadığı
 * için önerilmesi yanıltıcı; ayrıca toplama katılmadığından "bedava" dolgu ya da bırakılacak oyuncu gibi görünürdü. Kullanıcı oyuncuyu
 * elle toplama katmışsa (Σ ✓) istisna.
 */
export function outForTrades(p: Player, inc: Inclusion = DEFAULT_INCLUSION): boolean {
  if (overrideOf(p, inc) === true) return false
  return (Number(p.GP_MISSED_INJ) || 0) > LONG_INJURY_GAMES
}

/** Tahmini kabul ihtimali: rakibin değer farkı (aldığı − verdiği) ve kategori puanından */
export const acceptProb = (valueDelta: number, gainOpp = 0) => {
  const p = 1 / (1 + Math.exp(-(ACCEPT_VALUE_W * valueDelta + ACCEPT_GAIN_W * gainOpp - ACCEPT_OFFSET)))
  return Math.min(0.95, Math.max(0.05, p))
}
export const acceptLabel = (p: number) => (p >= 0.6 ? 'Yüksek' : p >= 0.4 ? 'Orta' : 'Düşük')

interface TeamState {
  name: string
  idx: number
  roster: Player[]
  sums: Float64Array
  vals: Float64Array
  ranks: number[]
  w: number[]
  /** Takasta değişmeden önce doldurulabilen slot (takas bunu düşüremez) */
  slotsNeeded: number
  /** Kadrodaki oyuncu sayısı (IL dahil) */
  size: number
  /** Takas öncesi kapasite (aktif yer + IL'e konabilecek oyuncular); kadro yeri bilinmiyorsa takas öncesi oyuncu sayısı */
  cap: number
}

/** Kazanç: önce puan (ortalama değişimleri, takımlar arası farka göre); eşitlikte ağırlıklı lig sırası yükselişi */
interface Score { gain: number; tie: number }
const cmpScore = (a: Score, b: Score) => b.gain - a.gain || b.tie - a.tie

const round2 = (v: number) => Math.round(v * 100) / 100
const round1 = (v: number) => Math.round(v * 10) / 10

export function suggestTrades(players: Player[], team: string, opts: SuggestOptions): SuggestResult {
  const cats = opts.cats ?? DEFAULT_CATS
  const inc = opts.inclusion ?? DEFAULT_INCLUSION
  const mode = opts.mode
  const valueMargin = opts.valueMargin ?? DEFAULT_VALUE_MARGIN
  const untouchable = new Set(opts.untouchable ?? [])
  const mustGive = new Set((opts.mustGive ?? []).filter((id) => !untouchable.has(id)))
  const limit = opts.limit ?? 20
  const sizes = opts.sizes?.length ? new Set(opts.sizes) : null

  const teams = fantasyTeams(players)
  const keys = statKeys(cats)
  const catIdx = cats.map((c): [number, number] => {
    const r = RATIO[c]
    return r ? [keys.indexOf(r[0]), keys.indexOf(r[1])] : [keys.indexOf(c), -1]
  })
  const vec = new Map(players.map((p) => [p.PLAYER_ID, makeVec(p, keys, mode, inc)]))
  const vecOf = (p: Player) => vec.get(p.PLAYER_ID)!
  const rosters = new Map(teams.map((t) => [t, players.filter((p) => p.FANTASY_TEAM === t)]))
  const sumsOf = (list: Player[]) => {
    const s = new Float64Array(keys.length)
    for (const p of list) { const v = vecOf(p); for (let i = 0; i < s.length; i++) s[i] += v[i] }
    return s
  }
  const sums = teams.map((t) => sumsOf(rosters.get(t)!))
  const pValue = new Map(players.map((p) => [p.PLAYER_ID, tradeValue(p, cats, mode)]))
  const valOf = (p: Player) => pValue.get(p.PLAYER_ID) ?? 0
  const replacement = replacementLevel(players.filter((p) => p.FANTASY_TEAM === FREE_AGENT && !outForTrades(p, inc)).map(valOf))
  const packageValue = (list: Player[]) => packageValueOf(list.map(valOf), replacement)
  const ownVals = sums.map((s) => catValues(s, catIdx))
  // Lig sırası ve takımlar arası fark lig tablosu / Takas Analizörü ile aynı kuralla: "Kadro sınırı uygula" açıksa sınırı aşan takımın
  // en düşük Z'lileri toplamdan çıkar (kalan sezonda köprü payıyla). Takastaki takımların kendi değişimi sınırsız değerlerden
  // hesaplanır (bırakma/ekleme ayrıca modellenir); sınırın altındaki takımda ikisi aynıdır.
  const vals = inc.rosterLimit
    ? teams.map((t, i) => {
      const tt = teamTotals(players, t, opts.punts ?? [], mode, cats, inc)
      return tt.dropped.length ? Float64Array.from(cats, (c) => tt.cats[c] ?? NaN) : ownVals[i]
    })
    : ownVals
  const sign = cats.map((c) => (lowerIsBetter(c) ? -1 : 1))
  const mean: number[] = [], spread: number[] = []
  cats.forEach((_, i) => {
    const xs = vals.map((v) => v[i]).filter((v) => !Number.isNaN(v))
    const m = xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0
    const sd = xs.length ? Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / xs.length) : 0
    mean.push(m)
    spread.push(sd > EPS ? sd : 1)
  })
  const L: League = { cats, sign, vals, mean, spread }
  const meIdx = teams.indexOf(team)
  const emptyNeeds: TeamNeeds = { ranks: {}, values: {}, weights: {}, punts: [] }
  const needs = meIdx >= 0 ? needsOf(L, meIdx) : emptyNeeds
  const weights: Weights = { ...needs.weights, ...(opts.weights ?? {}) }
  const result: SuggestResult = { team, teams, cats, needs, weights, evaluated: 0, items: [], injuredOut: [], hiddenCount: 0, replacement: 0, mustGive: [] }
  const ok = (p: Player) => !outForTrades(p, inc)
  if (meIdx < 0) return result

  const counted = (r: Player[]) => r.filter((p) => countsForTeam(p, inc))
  // Kadro yeri bilinmiyorsa kapasite takas öncesi oyuncu sayısı (eski kural: fark kadar bırak / ekle)
  const capacityOf = (r: Player[]) => (opts.rosterSize ? rosterCapacity(r, opts.rosterSize, opts.rosterSlots ?? null, inc) : r.length)
  const wVec = (ws: Weights) => cats.map((c) => Math.max(0, ws[c] ?? 1))
  const state = (idx: number, w: number[]): TeamState => {
    const others = vals.filter((_, t) => t !== idx)
    return {
      name: teams[idx], idx, roster: rosters.get(teams[idx])!, sums: sums[idx], vals: ownVals[idx], w,
      ranks: cats.map((_, i) => rankAmong(vals[idx][i], i, others, sign[i])),
      slotsNeeded: filledSlots(counted(rosters.get(teams[idx])!)),
      size: rosters.get(teams[idx])!.length,
      cap: capacityOf(rosters.get(teams[idx])!),
    }
  }
  const me = state(meIdx, wVec(weights))

  // Sıcak döngü: ara diziler yeniden kullanılır; saklanacak değerler kopyalanır (valuesAfter)
  const scratchSums = new Float64Array(keys.length)
  const scratchVals = new Float64Array(cats.length)
  /** Takımdan çıkan / takıma giren oyuncularla yeni kategori değerleri (paylaşılan dizi; bir sonraki çağrıda değişir) */
  const valuesInto = (t: TeamState, out: Player[], inn: Player[]) => {
    const s = scratchSums
    s.set(t.sums)
    for (const p of out) { const v = vecOf(p); for (let i = 0; i < s.length; i++) s[i] -= v[i] }
    for (const p of inn) { const v = vecOf(p); for (let i = 0; i < s.length; i++) s[i] += v[i] }
    return catValues(s, catIdx, scratchVals)
  }
  const valuesAfter = (t: TeamState, out: Player[], inn: Player[]) => valuesInto(t, out, inn).slice()
  /** Diğer takımlar (takas öncesi) + karşı takımın takas sonrası değerleri */
  const othersCache: (Float64Array[] | undefined)[][] = teams.map(() => [])
  const othersOf = (t: TeamState, counter: TeamState | null) => {
    const ci = counter ? counter.idx + 1 : 0
    return othersCache[t.idx][ci] ??= vals.filter((_, i) => i !== t.idx && i !== counter?.idx)
  }
  /**
   * Kategori puanı: takımın kategori ortalamasındaki değişim, ligdeki takımlar arası tipik farka (std) bölünür; × öncelik.
   * Ör. takımların AST'leri arasında tipik fark 2.5, takas AST'yi 2.0 artırıyor → +0.8 (öncelikliyse +1.6). TOV'da azalış artıdır.
   */
  const catScore = (t: TeamState, after: Float64Array, i: number) => {
    const d = after[i] - t.vals[i]
    return Number.isNaN(d) ? 0 : t.w[i] * sign[i] * d / spread[i]
  }
  /** Puan (ortalama değişimleri) + eşitlik bozucu (ağırlıklı lig sırası yükselişi) */
  const scoreOf = (t: TeamState, after: Float64Array, counter: TeamState | null, counterAfter: Float64Array | null): Score => {
    const base = othersOf(t, counter)
    let gain = 0, tie = 0
    for (let i = 0; i < cats.length; i++) {
      const w = t.w[i]
      if (w === 0) continue
      gain += catScore(t, after, i)
      let r = rankAmong(after[i], i, base, sign[i])
      if (counterAfter && better(counterAfter[i], after[i], sign[i])) r++
      tie += w * (t.ranks[i] - r)
    }
    return { gain, tie }
  }
  const changesOf = (t: TeamState, after: Float64Array, counter: TeamState, counterAfter: Float64Array) => {
    const base = othersOf(t, counter)
    const out: Partial<Record<Cat, CatChange>> = {}
    cats.forEach((c, i) => {
      let r = rankAmong(after[i], i, base, sign[i])
      if (better(counterAfter[i], after[i], sign[i])) r++
      const num = (v: number) => (Number.isNaN(v) ? null : v)
      out[c] = { before: num(t.vals[i]), after: num(after[i]), rankBefore: t.ranks[i], rankAfter: r, score: round2(catScore(t, after, i)) }
    })
    return out
  }

  const outIds = (out: Player[]) => new Set(out.map((p) => p.PLAYER_ID))
  /** Takımın takas öncesi değerleri lig tablosundaki gibi (kadro sınırı açıksa sınır uygulanmış); kapalıysa takımın kendisi */
  const limitedView = (t: TeamState): TeamState => (inc.rosterLimit ? { ...t, vals: vals[t.idx] } : t)
  /** Takas (bırakma/ekleme dahil) sonrası kategori değerleri, Takas Analizörü'yle aynı kuralla (`teamTotals`, kadro sınırı dahil) */
  const limitedAfter = (t: TeamState, o: { outs: Player[]; inns: Player[] }) => {
    const roster = rosterAfter(t, o.outs, o.inns).map((p) => (p.FANTASY_TEAM === t.name ? p : { ...p, FANTASY_TEAM: t.name }))
    const tt = teamTotals(roster, t.name, opts.punts ?? [], mode, cats, inc)
    return Float64Array.from(cats, (c) => tt.cats[c] ?? NaN)
  }
  const rosterAfter = (t: TeamState, out: Player[], inn: Player[]) => {
    const o = outIds(out)
    return [...t.roster.filter((p) => !o.has(p.PLAYER_ID)), ...inn]
  }
  const positionsOk = (t: TeamState, roster: Player[]) =>
    filledSlots(counted(roster)) >= Math.min(t.slotsNeeded, STARTING_SLOTS.length)

  /** Oyuncunun takıma değeri (aday budama için): çıkarılınca kaybedilen sıra / ortalama */
  const valueTo = (t: TeamState, p: Player) => {
    const s = scoreOf(t, valuesInto(t, [p], []), null, null)
    return -(s.gain + s.tie)
  }
  const byValue = (t: TeamState, list: Player[]) =>
    list.map((p) => [p, valueTo(t, p)] as const).sort((a, b) => b[1] - a[1]).map(([p]) => p)

  const freeAgents = players.filter((p) => p.FANTASY_TEAM === FREE_AGENT && ok(p))
  const faCache = new Map<string, Player[]>()
  const topFreeAgents = (t: TeamState) => {
    if (!faCache.has(t.name)) {
      faCache.set(t.name, freeAgents
        .map((p) => [p, scoreOf(t, valuesInto(t, [], [p]), null, null)] as const)
        .sort((a, b) => cmpScore(a[1], b[1])).slice(0, FA_POOL).map(([p]) => p))
    }
    return faCache.get(t.name)!
  }
  const weakCache = new Map<string, Player[]>()
  /** Takımın en zayıf oyuncuları (bırakma adayları), değeri küçükten büyüğe */
  const weakest = (t: TeamState) => {
    // Takaslamak istediğim oyuncu bırakılacaklar arasına girmez (amaç onu takasla değerlendirmek)
    if (!weakCache.has(t.name)) weakCache.set(t.name, byValue(t, t.roster.filter((p) => ok(p) && !(t.name === team && mustGive.has(p.PLAYER_ID))))
      .reverse().slice(0, DROP_POOL + 2))
    return weakCache.get(t.name)!
  }

  interface Option extends Score { outs: Player[]; inns: Player[]; drops: Player[]; adds: Player[] }
  /**
   * Takas sonrası kadro seçenekleri, kazanca göre büyükten küçüğe (pozisyon kontrolü yapılmadan).
   * Kadro yeri aşılırsa fazlası kadar yeni gelmeyen oyuncu bırakılır; kadro azalırsa en iyi serbest oyunculardan eksik kadarı eklenir
   * (hiçbiri pozisyonu geçmezse eksik kalabilir; `rosterBalance`). Karşı takım takasın yalın hâliyle (bırakma/ekleme olmadan) sayılır.
   */
  const options = (t: TeamState, out: Player[], inn: Player[], counter: TeamState, counterAfter: Float64Array): Option[] => {
    const opt = (drops: Player[], adds: Player[]): Option => {
      const outs = [...out, ...drops], inns = [...inn, ...adds]
      const sc = scoreOf(t, valuesInto(t, outs, inns), counter, counterAfter)
      return { outs, inns, drops, adds, gain: sc.gain, tie: sc.tie }
    }
    const after = rosterAfter(t, out, inn)
    const { drops, adds: addCount } = rosterBalance(t.size, after.length, t.cap, opts.rosterSize ? capacityOf(after) : t.size)
    let list: Option[]
    if (drops > 0) {
      const o = outIds(out)
      const pool = weakest(t).filter((p) => !o.has(p.PLAYER_ID)).slice(0, DROP_POOL)
      list = (drops === 1 ? pool.map((p) => [p]) : pairs(pool)).map((d) => opt(d, []))
    } else if (addCount > 0) {
      const fas = topFreeAgents(t)
      const adds = addCount === 1 ? fas.map((p) => [p]) : [...pairs(fas.slice(0, FA_PAIR_POOL)), ...fas.map((p) => [p])]
      list = [...adds.map((a) => opt([], a)), opt([], [])]
    } else list = [opt([], [])]
    return list.sort(cmpScore)
  }
  /** Pozisyon kontrolünü geçen en iyi seçenek; kazancı `minGain`'in altındaysa (ya da hiçbiri geçmezse) null. */
  const settle = (list: Option[], t: TeamState, minGain: number): Option | null => {
    for (const o of list) {
      if (o.gain < minGain) return null
      if (positionsOk(t, rosterAfter(t, o.outs, o.inns))) return o
    }
    return null
  }

  /** Takasa girecek paketler: tekler, en değerli 8'den ikililer, en değerli 6'dan üçlüler */
  const combos = (pool: Player[], ranked: Player[]): Player[][] => {
    const top = ranked.slice(0, PAIR_POOL), top3 = ranked.slice(0, TRIPLE_POOL)
    const out: Player[][] = pool.map((p) => [p])
    out.push(...pairs(top))
    if (MAX_SIDE >= 3) {
      for (let i = 0; i < top3.length; i++) for (let j = i + 1; j < top3.length; j++)
        for (let k = j + 1; k < top3.length; k++) out.push([top3[i], top3[j], top3[k]])
    }
    return out
  }
  const sizeOk = (g: number, r: number) => !sizes || sizes.has(`${g}-${r}`)

  const tradeable = me.roster.filter((p) => !untouchable.has(p.PLAYER_ID) && ok(p))
  // Takaslamak istediklerim seçildiyse: ikili/üçlü havuzlarına öncelikle girer (değeri düşük olsa da), paketlerden sadece onları içerenler kalır
  const wanted = tradeable.filter((p) => mustGive.has(p.PLAYER_ID))
  const ranked = byValue(me, tradeable)
  const giveSets = wanted.length
    ? combos(tradeable, [...wanted, ...ranked.filter((p) => !mustGive.has(p.PLAYER_ID))]).filter((g) => g.some((p) => mustGive.has(p.PLAYER_ID)))
    : combos(tradeable, ranked)
  result.mustGive = wanted
  const opponents = teams.filter((t) => t !== team && (!opts.opponent || t === opts.opponent))
  result.injuredOut = players.filter((p) => (p.FANTASY_TEAM === team || opponents.includes(p.FANTASY_TEAM)) && outForTrades(p, inc))

  // Adaylar hafif tutulur; ayrıntılar (kategori değişimleri) sadece seçilen öneriler için hesaplanır
  interface Candidate extends Diversifiable {
    opp: TeamState; mine: Option; theirs: Option; myAfter: Float64Array; oppAfter: Float64Array; gainOpp: number; tie: number
    balance: number; valueGive: number; valueGet: number; valueDelta: number
  }
  const all: Candidate[] = []
  for (const oppName of opponents) {
    const oi = teams.indexOf(oppName)
    const opp = state(oi, wVec(needsOf(L, oi).weights))
    const oppPool = opp.roster.filter(ok)
    const getSets = combos(oppPool, byValue(opp, oppPool))
    for (const give of giveSets) {
      for (const get of getSets) {
        if (!sizeOk(give.length, get.length)) continue
        result.evaluated++
        // Değer dengesi (ucuz, önce): rakip oyuncu değerinde (serbest oyuncu seviyesi üstü Z) en fazla `valueMargin` kaybedebilir.
        // Eklenen serbest oyuncular ve bırakılanlar sayılmaz: serbest oyuncuyu herkes alabilir, açılan kadro yeri seviye farkında zaten var.
        const valueGive = packageValue(give), valueGet = packageValue(get)
        const valueDelta = valueGive - valueGet
        if (valueDelta < -valueMargin) continue
        const bareMe = valuesAfter(me, give, get)
        const bareOpp = valuesAfter(opp, get, give)
        // Önce kazançlar, sonra sadece eşiği geçenlerde pozisyon kontrolü
        const myOpts = options(me, give, get, opp, bareOpp)
        if (myOpts[0].gain <= MIN_GAIN) continue
        const mine = settle(myOpts, me, MIN_GAIN)
        if (!mine) continue
        // Rakip kendisi için en iyi bırakma/eklemeyi yapar, kadrosu pozisyonları doldurabilmeli. Kabulü değer dengesi belirler (aşağıda).
        const theirs = settle(options(opp, get, give, me, bareMe), opp, -Infinity)
        if (!theirs) continue
        // Son hesap: iki tarafın bırakma/ekleme sonrası değerleriyle
        const myAfter = valuesAfter(me, mine.outs, mine.inns)
        const oppAfter = valuesAfter(opp, theirs.outs, theirs.inns)
        const fMe = scoreOf(me, myAfter, opp, oppAfter)
        const fOpp = scoreOf(opp, oppAfter, me, myAfter)
        // Rakip kategorilerinde de çok kaybetmemeli (sınır değer dengesiyle birlikte gevşer)
        if (fMe.gain <= MIN_GAIN || fOpp.gain < -OPP_CAT_GUARD - valueMargin) continue
        all.push({
          key: tradeKey(give, get), give, get, opp, mine, theirs, myAfter, oppAfter,
          gainMe: round2(fMe.gain), gainOpp: round2(fOpp.gain), tie: fMe.tie,
          balance: round2(fMe.gain), valueGive, valueGet, valueDelta,
        })
      }
    }
  }

  // En çok puan kazandıran üstte; eşitse rakip için değeri daha iyi olan (kabul ihtimali yüksek), sonra lig sırası yükselişi.
  // Tip seçilmediyse liste tiplere dengeli dağıtılır (2-1'ler serbest oyuncu eklemesiyle kolay kazandığı için listeyi kaplamasın).
  const sortAll = () => all.sort((a, b) => b.gainMe - a.gainMe || b.valueDelta - a.valueDelta || b.tie - a.tie)
  sortAll()
  // "Kadro sınırı uygula" açıksa adaylar Takas Analizörü'yle aynı kuralla yeniden hesaplanır: takas sonrası kadroda sınırı aşan
  // en düşük Z'liler toplamdan çıkar (kalan sezonda köprü payıyla). Hızlı hesap sınırsız toplamlarla yapıldığı için kartta gösterilen
  // değerler, puanlar ve lig sıraları analizörden farklı çıkabiliyordu. Bütün adaylar yeniden puanlanır (sıralama da değişebilir).
  if (inc.rosterLimit && all.length) {
    const exact = all.filter((c) => {
      const meX = limitedView(me), oppX = limitedView(c.opp)
      const myAfter = limitedAfter(me, c.mine), oppAfter = limitedAfter(c.opp, c.theirs)
      const fMe = scoreOf(meX, myAfter, oppX, oppAfter)
      const fOpp = scoreOf(oppX, oppAfter, meX, myAfter)
      if (fMe.gain <= MIN_GAIN || fOpp.gain < -OPP_CAT_GUARD - valueMargin) return false
      Object.assign(c, { myAfter, oppAfter, gainMe: round2(fMe.gain), gainOpp: round2(fOpp.gain), balance: round2(fMe.gain), tie: fMe.tie })
      return true
    })
    all.length = 0
    all.push(...exact)
    sortAll()
  }
  const hidden = new Set(opts.hidden ?? [])
  const visible = hidden.size ? all.filter((c) => !hidden.has(c.key)) : all
  result.hiddenCount = all.length - visible.length
  result.replacement = round1(replacement)
  result.items = pickDiverse(visible, limit, !sizes || sizes.size > 1, mustGive).map((c): Suggestion => {
    const { key, give, get, opp, mine, theirs, myAfter, oppAfter, gainMe, gainOpp, balance, valueGive, valueGet, valueDelta } = c
    const meV = limitedView(me), oppV = limitedView(opp)
    const changesMe = changesOf(meV, myAfter, oppV, oppAfter)
    const why = cats
      .map((c) => [c, changesMe[c]!.score] as const)
      .filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([c]) => c)
    return {
      key, opponent: opp.name, give, get,
      myDrops: mine.drops, myAdds: mine.adds, oppDrops: theirs.drops, oppAdds: theirs.adds,
      gainMe, gainOpp, balance, valueGive: round1(valueGive), valueGet: round1(valueGet), valueDelta: round1(valueDelta),
      playerValues: Object.fromEntries([...give, ...get, ...mine.drops, ...mine.adds, ...theirs.drops, ...theirs.adds]
        .map((p) => [p.PLAYER_ID, round1(valOf(p))])),
      acceptProb: acceptProb(valueDelta, gainOpp),
      changesMe, changesOpp: changesOf(oppV, oppAfter, meV, myAfter), why,
    }
  })
  return result
}

export { rosterBalance }

export const tradeKey = (give: Player[], get: Player[]) =>
  `${give.map((p) => p.PLAYER_ID).sort((a, b) => a - b).join(',')}>${get.map((p) => p.PLAYER_ID).sort((a, b) => a - b).join(',')}`

/** İkili kombinasyonlar */
function pairs<T>(xs: T[]): T[][] {
  const out: T[][] = []
  for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) out.push([xs[i], xs[j]])
  return out
}

/** Boş olmayan alt kümeler (en fazla 3 elemanlı listeler için) */
const subsets = <T>(xs: T[]): T[][] => {
  const out: T[][] = []
  for (let m = 1; m < 1 << xs.length; m++) out.push(xs.filter((_, i) => m & (1 << i)))
  return out
}


/**
 * Sıralı listeden çeşitli öneriler: daha küçük bir alt takas (aynı oyunculardan) en az aynı kazancı veriyorsa büyüğü elenir;
 * bir oyuncu en fazla MAX_PER_PLAYER öneride görünür (`uncapped`: takaslamak istenenler hariç). `mix`: takas tipleri (1-1, 2-1 ...)
 * listeye dengeli dağıtılır.
 */
export interface Diversifiable { key: string; give: Player[]; get: Player[]; gainMe: number; balance?: number }

export function pickDiverse<T extends Diversifiable>(sorted: T[], limit: number, mix = false, uncapped: Set<number> = new Set()): T[] {
  const byKey = new Map(sorted.map((s) => [s.key, s]))
  const seen = new Map<number, number>()
  const out: T[] = []
  const picked = new Set<string>()
  const allowed = (s: T) => {
    if (picked.has(s.key)) return false
    if (s.give.length + s.get.length > 2) {
      const dominated = subsets(s.give).some((g) => subsets(s.get).some((r) => {
        if (g.length === s.give.length && r.length === s.get.length) return false
        const sub = byKey.get(tradeKey(g, r))
        return !!sub && (sub.balance ?? sub.gainMe) >= (s.balance ?? s.gainMe) && sub.gainMe >= s.gainMe
      }))
      if (dominated) return false
    }
    const ids = [...s.give, ...s.get].map((p) => p.PLAYER_ID)
    return !ids.some((id) => !uncapped.has(id) && (seen.get(id) ?? 0) >= MAX_PER_PLAYER)
  }
  const take = (s: T) => {
    ;[...s.give, ...s.get].forEach((p) => seen.set(p.PLAYER_ID, (seen.get(p.PLAYER_ID) ?? 0) + 1))
    picked.add(s.key)
    out.push(s)
  }
  if (mix) {
    // Tipler sırayla birer öneri verir (her tipin sıradaki en iyisi): liste tipler arasında eşit paylaşılır;
    // bir tipin uygun önerisi bitince diğerleri devam eder. En iyi önerisi daha iyi olan tip önce gelir.
    const types = [...new Set(sorted.map(sizeOf))]
    const queues = new Map(types.map((t) => [t, sorted.filter((s) => sizeOf(s) === t)]))
    let progress = true
    while (out.length < limit && progress) {
      progress = false
      for (const t of types) {
        if (out.length >= limit) break
        const q = queues.get(t)!
        while (q.length && !allowed(q[0])) q.shift()
        const s = q.shift()
        if (!s) continue
        take(s)
        progress = true
      }
    }
  }
  for (const s of sorted) {
    if (out.length >= limit) break
    if (allowed(s)) take(s)
  }
  // Tipler karışık seçildiyse yine dengeli kazanca göre sırala
  return mix ? out.sort((a, b) => (b.balance ?? b.gainMe) - (a.balance ?? a.gainMe) || b.gainMe - a.gainMe) : out
}

// ---------- Takastaki oyuncuların ortalamaları (kart tablosu) ----------

export type CatValues = Partial<Record<Cat, number | null>>
export interface AvgRow { player: Player; note?: string; values: CatValues }
export interface TradeAverages {
  /** Benden çıkanlar: verdiklerim + bıraktıklarım */
  out: AvgRow[]
  /** Bana gelenler: aldıklarım + eklediğim serbest oyuncular */
  in: AvgRow[]
  outTotal: CatValues
  inTotal: CatValues
  /** Gelen − giden (oranlarda birleşik isabet/denemeden); `good`: benim için iyi mi (TOV'da azalış iyi), küçük farkta null */
  diff: CatValues
  good: Partial<Record<Cat, boolean | null>>
}

/** Takasa giren oyuncuların seçili görünümdeki kategori değerleri, paket toplamları ve fark (benim açımdan).
 *  `counts`: toplama katılmayan (Σ ✗) oyuncu satırda kalır, toplam ve farka girmez. */
export function tradeAverages(s: Pick<Suggestion, 'give' | 'get' | 'myDrops' | 'myAdds'>, cats: Cat[], mode: StatMode,
  counts: (p: Player) => boolean = () => true): TradeAverages {
  const row = (p: Player, note?: string): AvgRow => ({ player: p, note, values: Object.fromEntries(cats.map((c) => [c, catVal(p, c, mode)])) })
  const outPlayers = [...s.give, ...s.myDrops], inPlayers = [...s.get, ...s.myAdds]
  const total = (ps: Player[]): CatValues => Object.fromEntries(cats.map((c) => [c, ps.length ? groupVal(ps, c, mode) : null]))
  const outTotal = total(outPlayers.filter(counts)), inTotal = total(inPlayers.filter(counts))
  const diff: CatValues = {}, good: TradeAverages['good'] = {}
  for (const c of cats) {
    const a = inTotal[c], b = outTotal[c]
    // Oranda bir taraf boşsa (ör. hiç atış yok) fark yok sayılır
    const d = a === null || a === undefined || b === null || b === undefined ? null : a - b
    diff[c] = d
    const eps = isPct(c) ? 0.0005 : c === 'ATO' ? 0.005 : 0.05
    good[c] = d === null || Math.abs(d) < eps ? null : lowerIsBetter(c) ? d < 0 : d > 0
  }
  return {
    out: [...s.give.map((p) => row(p)), ...s.myDrops.map((p) => row(p, 'bırakılır'))],
    in: [...s.get.map((p) => row(p)), ...s.myAdds.map((p) => row(p, 'serbest'))],
    outTotal, inTotal, diff, good,
  }
}

/** Fark satırının metni: yüzdelerde yüzde puanı, A/T'de 2 basamak, diğerleri görünüme göre */
export function fmtAvgDiff(t: TradeAverages, c: Cat, mode: StatMode): string {
  const d = t.diff[c]
  if (d === null || d === undefined) return '-'
  const v = Math.abs(d)
  const text = isPct(c) ? (v * 100).toFixed(1) : c === 'ATO' ? v.toFixed(2) : fmtVal(v, mode)
  return `${Number(text) === 0 ? '' : d > 0 ? '+' : '−'}${text}`
}
