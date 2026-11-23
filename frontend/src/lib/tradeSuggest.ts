// Takas önerileri (saf fonksiyonlar): seçilen takım için, kullanıcının kategori ağırlıklarıyla en çok fayda sağlayan
// ve karşı takımın (otomatik ihtiyacına göre) makul ölçüde kabul edebileceği 1-1, 1-2, 2-1, 2-2 takaslar.
// Tasarım: proje dokümanı "Takas Öneri Sistemi".
import type { Cat, Player } from '../api/types'
import {
  countsForTeam, DEFAULT_CATS, DEFAULT_INCLUSION, fantasyTeams, FREE_AGENT, lowerIsBetter, RATIO, statVal, type Inclusion,
} from './stats'

/** Öneri hesabında kullanılabilen görünümler (toplam görünümü takas için anlamsız) */
export type SuggestMode = 'avg' | 'l15' | 'ros'
export const SUGGEST_MODES: { id: SuggestMode; label: string }[] = [
  { id: 'ros', label: 'Kalan Sezon (Tahmin)' },
  { id: 'avg', label: 'Maç Başı' },
  { id: 'l15', label: 'Son 15 Gün' },
]

export type Weights = Partial<Record<Cat, number>>

export const DEFAULT_TOLERANCE = 0.5
export const MAX_WEIGHT = 2
/** 2'li kombinasyonlara girecek en değerli oyuncu sayısı (takım başına) */
export const PAIR_POOL = 10
/** 2-1 takaslarda denenecek en iyi serbest oyuncu sayısı */
const FA_POOL = 8
/** Kadro artınca bırakılmak üzere denenecek en zayıf oyuncu sayısı */
const DROP_POOL = 6
/** Bir oyuncu en fazla bu kadar öneride görünür */
const MAX_PER_PLAYER = 3
/** Kabul ihtimali eğrisinin ölçeği (ağırlıklı takım z) */
const ACCEPT_SCALE = 0.5
const MAX_AUTO_PUNTS = 2
/** Bundan küçük kazanç öneri sayılmaz */
const MIN_GAIN = 0.01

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

// ---------- Takım değeri ----------

/** Hesapta kullanılan sayaç anahtarları: sayaç kategorileri + oranların pay/paydası */
function statKeys(cats: Cat[]): string[] {
  const keys = new Set<string>()
  for (const c of cats) (RATIO[c] ?? [c]).forEach((k) => keys.add(k))
  return [...keys]
}

interface Ctx {
  cats: Cat[]
  keys: string[]
  /** Kategori → [pay indeksi, payda indeksi] ya da [sayaç indeksi, -1] */
  catIdx: [number, number][]
  mean: number[]
  std: number[]
  vec: Map<number, Float64Array>
}

function makeVec(p: Player, ctx: Pick<Ctx, 'keys'>, mode: SuggestMode, inc: Inclusion): Float64Array {
  const v = new Float64Array(ctx.keys.length)
  // Toplama katılmayan (uzun süreli sakat / Σ ✗) oyuncu takım değerine katkı yapmaz (lig tablosuyla aynı kural)
  if (!countsForTeam(p, inc)) return v
  ctx.keys.forEach((k, i) => { v[i] = statVal(p, k, mode) })
  return v
}

function sumVecs(vs: Float64Array[], n: number): Float64Array {
  const s = new Float64Array(n)
  for (const v of vs) for (let i = 0; i < n; i++) s[i] += v[i]
  return s
}

/** Kategori değerleri (oranlarda payda yoksa null) */
function catValues(sums: Float64Array, ctx: Pick<Ctx, 'catIdx'>): (number | null)[] {
  return ctx.catIdx.map(([a, b]) => (b === -1 ? sums[a] : sums[b] > 0 ? sums[a] / sums[b] : null))
}

/** Takım düzeyinde z (TOV ters); değer yoksa lig ortalaması (0). */
function teamZ(sums: Float64Array, ctx: Ctx): number[] {
  return catValues(sums, ctx).map((v, i) => {
    if (v === null) return 0
    const z = (v - ctx.mean[i]) / ctx.std[i]
    return lowerIsBetter(ctx.cats[i]) ? -z : z
  })
}

// ---------- Otomatik ağırlık ve punt ----------

/** Kategori sırasından ağırlık: ortadakiler (kazanılabilir) 1, en üst ve en alt 0.5'e yakın. */
export function rankWeight(rank: number, n: number): number {
  const mid = (n + 1) / 2
  return Math.round((1 - 0.5 * Math.abs(rank - mid) / mid) * 100) / 100
}

export interface TeamNeeds {
  /** Kategori → ligdeki sıra (1 = en iyi) */
  ranks: Partial<Record<Cat, number>>
  /** Kategori → takım düzeyinde z */
  z: Partial<Record<Cat, number>>
  /** Otomatik ağırlıklar (punt'lar 0) */
  weights: Weights
  punts: Cat[]
}

/** Sıra: z'si daha yüksek takım sayısı + 1 */
function rankOf(zs: number[], mine: number): number {
  return zs.filter((z) => z > mine + 1e-9).length + 1
}

/**
 * Otomatik punt: son 2 sıradaysa ve bir üstteki takımdan 1σ'dan fazla gerideyse (takım z farkı > 1).
 * En fazla 2 kategori (fark en büyük olanlar). 4'ten az takımlı ligde punt yok.
 */
function autoPunts(cats: Cat[], allZ: number[][], me: number): Cat[] {
  const n = allZ.length
  if (n < 4) return []
  const found: [Cat, number][] = []
  cats.forEach((c, i) => {
    const zs = allZ.map((t) => t[i])
    const mine = zs[me]
    if (rankOf(zs, mine) < n - 1) return
    const above = zs.filter((z) => z > mine + 1e-9)
    if (!above.length) return
    const gap = Math.min(...above) - mine
    if (gap > 1) found.push([c, gap])
  })
  return found.sort((a, b) => b[1] - a[1]).slice(0, MAX_AUTO_PUNTS).map(([c]) => c)
}

function needsOf(cats: Cat[], allZ: number[][], me: number): TeamNeeds {
  const n = allZ.length
  const punts = autoPunts(cats, allZ, me)
  const ranks: TeamNeeds['ranks'] = {}, z: TeamNeeds['z'] = {}, weights: Weights = {}
  cats.forEach((c, i) => {
    const r = rankOf(allZ.map((t) => t[i]), allZ[me][i])
    ranks[c] = r
    z[c] = Math.round(allZ[me][i] * 100) / 100
    weights[c] = punts.includes(c) ? 0 : rankWeight(r, n)
  })
  return { ranks, z, weights, punts }
}

// ---------- Öneriler ----------

export interface SuggestOptions {
  mode: SuggestMode
  cats?: Cat[]
  inclusion?: Inclusion
  /** Kullanıcının ağırlıkları (yoksa otomatik) */
  weights?: Weights
  /** Karşı tarafın kaybedebileceği en fazla ağırlıklı z */
  tolerance?: number
  /** Verilmeyecek oyuncular */
  untouchable?: number[]
  /** Sadece bu rakiple ('' = hepsi) */
  opponent?: string
  limit?: number
}

export interface Suggestion {
  key: string
  opponent: string
  give: Player[]
  get: Player[]
  /** 2-1 dengesi: kadrosu artan takım en zayıfını bırakır, azalan en iyi uygun serbest oyuncuyu ekler */
  myDrop: Player | null
  myAdd: Player | null
  oppDrop: Player | null
  oppAdd: Player | null
  gainMe: number
  gainOpp: number
  acceptProb: number
  /** Takım z değişimi (kategori bazında) */
  deltaMe: Partial<Record<Cat, number>>
  deltaOpp: Partial<Record<Cat, number>>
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
}

export const acceptProb = (gainOpp: number) => 1 / (1 + Math.exp(-gainOpp / ACCEPT_SCALE))
export const acceptLabel = (p: number) => (p >= 0.6 ? 'Yüksek' : p >= 0.4 ? 'Orta' : 'Düşük')

interface TeamState {
  name: string
  roster: Player[]
  sums: Float64Array
  z: number[]
  w: number[]
  /** Takasta değişmeden önce doldurulabilen slot (takas bunu düşüremez) */
  slotsNeeded: number
}

const round2 = (v: number) => Math.round(v * 100) / 100

export function suggestTrades(players: Player[], team: string, opts: SuggestOptions): SuggestResult {
  const cats = opts.cats ?? DEFAULT_CATS
  const inc = opts.inclusion ?? DEFAULT_INCLUSION
  const mode = opts.mode
  const tolerance = opts.tolerance ?? DEFAULT_TOLERANCE
  const untouchable = new Set(opts.untouchable ?? [])
  const limit = opts.limit ?? 20

  const teams = fantasyTeams(players)
  const keys = statKeys(cats)
  const catIdx = cats.map((c): [number, number] => {
    const r = RATIO[c]
    return r ? [keys.indexOf(r[0]), keys.indexOf(r[1])] : [keys.indexOf(c), -1]
  })
  const base = { cats, keys, catIdx }
  const vec = new Map(players.map((p) => [p.PLAYER_ID, makeVec(p, base, mode, inc)]))
  const vecOf = (p: Player) => vec.get(p.PLAYER_ID)!
  const rosters = new Map(teams.map((t) => [t, players.filter((p) => p.FANTASY_TEAM === t)]))
  const sums = new Map(teams.map((t) => [t, sumVecs(rosters.get(t)!.map(vecOf), keys.length)]))

  // Lig ortalaması / std (takas öncesi takım değerleri; takas sonrası da bu ölçekle)
  const vals = teams.map((t) => catValues(sums.get(t)!, base))
  const mean: number[] = [], std: number[] = []
  cats.forEach((_, i) => {
    const xs = vals.map((v) => v[i]).filter((v): v is number => v !== null)
    const m = xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0
    const sd = xs.length ? Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / xs.length) : 0
    mean.push(m)
    std.push(sd > 1e-9 ? sd : 1)
  })
  const ctx: Ctx = { ...base, mean, std, vec }
  const allZ = teams.map((t) => teamZ(sums.get(t)!, ctx))
  const meIdx = teams.indexOf(team)
  const emptyNeeds: TeamNeeds = { ranks: {}, z: {}, weights: {}, punts: [] }
  const needs = meIdx >= 0 ? needsOf(cats, allZ, meIdx) : emptyNeeds
  const weights: Weights = { ...needs.weights, ...(opts.weights ?? {}) }
  const result: SuggestResult = { team, teams, cats, needs, weights, evaluated: 0, items: [] }
  if (meIdx < 0) return result

  const counted = (r: Player[]) => r.filter((p) => countsForTeam(p, inc))
  const state = (name: string, w: number[]): TeamState => {
    const roster = rosters.get(name)!
    return {
      name, roster, sums: sums.get(name)!, z: allZ[teams.indexOf(name)], w,
      slotsNeeded: filledSlots(counted(roster)),
    }
  }
  const wVec = (ws: Weights) => cats.map((c) => Math.max(0, ws[c] ?? 1))
  const me = state(team, wVec(weights))

  // Sıcak döngü: her aday için birkaç kez çağrılır; ara dizi ayırmadan hesaplanır
  const scratch = new Float64Array(keys.length)
  const sign = cats.map((c) => (lowerIsBetter(c) ? -1 : 1))
  const fillSums = (t: TeamState, out: Player[], inn: Player[]) => {
    scratch.set(t.sums)
    for (const p of out) { const v = vecOf(p); for (let i = 0; i < scratch.length; i++) scratch[i] -= v[i] }
    for (const p of inn) { const v = vecOf(p); for (let i = 0; i < scratch.length; i++) scratch[i] += v[i] }
  }
  /** Takımdan çıkan / takıma giren oyuncularla ağırlıklı kazanç (takım z değişimi × ağırlık) */
  const gainOf = (t: TeamState, out: Player[], inn: Player[]) => {
    fillSums(t, out, inn)
    let gain = 0
    for (let i = 0; i < catIdx.length; i++) {
      if (t.w[i] === 0) continue
      const [a, b] = catIdx[i]
      const v = b === -1 ? scratch[a] : scratch[b] > 0 ? scratch[a] / scratch[b] : null
      const z = v === null ? 0 : sign[i] * (v - mean[i]) / std[i]
      gain += t.w[i] * (z - t.z[i])
    }
    return gain
  }
  /** Yeni takım z'leri (sadece seçilen öneri için) */
  const zAfter = (t: TeamState, out: Player[], inn: Player[]) => {
    fillSums(t, out, inn)
    return teamZ(scratch, ctx)
  }
  const outIds = (out: Player[]) => new Set(out.map((p) => p.PLAYER_ID))
  const rosterAfter = (t: TeamState, out: Player[], inn: Player[]) => {
    const o = outIds(out)
    return [...t.roster.filter((p) => !o.has(p.PLAYER_ID)), ...inn]
  }
  const positionsOk = (t: TeamState, roster: Player[]) =>
    filledSlots(counted(roster)) >= Math.min(t.slotsNeeded, STARTING_SLOTS.length)

  /** Oyuncunun takıma değeri: çıkarılınca kaybedilen ağırlıklı z */
  const valueTo = (t: TeamState, p: Player) => -gainOf(t, [p], [])

  const freeAgents = players.filter((p) => p.FANTASY_TEAM === FREE_AGENT)
  const faCache = new Map<string, Player[]>()
  const topFreeAgents = (t: TeamState) => {
    if (!faCache.has(t.name)) {
      faCache.set(t.name, freeAgents
        .map((p) => [p, gainOf(t, [], [p])] as const)
        .sort((a, b) => b[1] - a[1]).slice(0, FA_POOL).map(([p]) => p))
    }
    return faCache.get(t.name)!
  }

  const weakCache = new Map<string, Player[]>()
  /** Takımın en zayıf oyuncuları (bırakma adayları), değeri küçükten büyüğe */
  const weakest = (t: TeamState) => {
    if (!weakCache.has(t.name)) {
      weakCache.set(t.name, t.roster.map((p) => [p, valueTo(t, p)] as const).sort((a, b) => a[1] - b[1])
        .slice(0, DROP_POOL + 2).map(([p]) => p))
    }
    return weakCache.get(t.name)!
  }
  interface Option { outs: Player[]; inns: Player[]; drop: Player | null; add: Player | null; gain: number }
  /**
   * Takas sonrası kadro seçenekleri, kazanca göre büyükten küçüğe (pozisyon kontrolü yapılmadan).
   * Kadro artarsa yeni gelmeyen bir oyuncu bırakılır; azalırsa en iyi serbest oyunculardan biri eklenir
   * (hiçbiri pozisyonu geçmezse eksik kalabilir).
   */
  const options = (t: TeamState, out: Player[], inn: Player[]): Option[] => {
    const diff = inn.length - out.length
    const opt = (outs: Player[], inns: Player[], drop: Player | null, add: Player | null): Option =>
      ({ outs, inns, drop, add, gain: gainOf(t, outs, inns) })
    let list: Option[]
    if (diff === 0) list = [opt(out, inn, null, null)]
    else if (diff > 0) {
      const o = outIds(out)
      list = weakest(t).filter((p) => !o.has(p.PLAYER_ID)).slice(0, DROP_POOL).map((p) => opt([...out, p], inn, p, null))
    } else {
      list = [...topFreeAgents(t).map((fa) => opt(out, [...inn, fa], null, fa)), opt(out, inn, null, null)]
    }
    return list.sort((a, b) => b.gain - a.gain)
  }
  /** Pozisyon kontrolünü geçen en iyi seçenek; kazancı `minGain`'in altındaysa (ya da hiçbiri geçmezse) null. */
  const settle = (list: Option[], t: TeamState, minGain: number): Option | null => {
    for (const o of list) {
      if (o.gain < minGain) return null
      if (positionsOk(t, rosterAfter(t, o.outs, o.inns))) return o
    }
    return null
  }

  const combos = (pool: Player[], ranked: Player[]): Player[][] => {
    const top = ranked.slice(0, PAIR_POOL)
    const out: Player[][] = pool.map((p) => [p])
    for (let i = 0; i < top.length; i++) for (let j = i + 1; j < top.length; j++) out.push([top[i], top[j]])
    return out
  }
  const byValue = (t: TeamState, list: Player[]) =>
    list.map((p) => [p, valueTo(t, p)] as const).sort((a, b) => b[1] - a[1]).map(([p]) => p)

  const tradeable = me.roster.filter((p) => !untouchable.has(p.PLAYER_ID))
  const giveSets = combos(tradeable, byValue(me, tradeable))
  const opponents = teams.filter((t) => t !== team && (!opts.opponent || t === opts.opponent))
  const delta = (a: number[], b: number[]) => Object.fromEntries(cats.map((c, i) => [c, round2(a[i] - b[i])])) as Partial<Record<Cat, number>>

  // Adaylar hafif tutulur; ayrıntılar (kategori değişimleri) sadece seçilen öneriler için hesaplanır
  interface Candidate extends Diversifiable { opp: TeamState; mine: Option; theirs: Option; gainOpp: number }
  const all: Candidate[] = []
  for (const oppName of opponents) {
    const oi = teams.indexOf(oppName)
    const opp = state(oppName, wVec(needsOf(cats, allZ, oi).weights))
    const getSets = combos(opp.roster, byValue(opp, opp.roster))
    for (const give of giveSets) {
      for (const get of getSets) {
        result.evaluated++
        // Önce kazançlar (ucuz), sonra sadece eşiği geçenlerde pozisyon kontrolü
        const myOpts = options(me, give, get)
        if (myOpts[0].gain <= MIN_GAIN) continue
        const oppOpts = options(opp, get, give)
        if (oppOpts[0].gain < -tolerance) continue
        const mine = settle(myOpts, me, MIN_GAIN)
        if (!mine) continue
        const theirs = settle(oppOpts, opp, -tolerance)
        if (!theirs) continue
        all.push({ key: tradeKey(give, get), give, get, opp, mine, theirs, gainMe: round2(mine.gain), gainOpp: round2(theirs.gain) })
      }
    }
  }

  all.sort((a, b) => b.gainMe - a.gainMe || b.gainOpp - a.gainOpp)
  result.items = pickDiverse(all, limit).map(({ key, give, get, opp, mine, theirs, gainMe, gainOpp }): Suggestion => {
    const deltaMe = delta(zAfter(me, mine.outs, mine.inns), me.z)
    const why = cats
      .map((c, i) => [c, me.w[i] * (deltaMe[c] ?? 0)] as const)
      .filter(([, v]) => v > 0.05).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([c]) => c)
    return {
      key, opponent: opp.name, give, get,
      myDrop: mine.drop, myAdd: mine.add, oppDrop: theirs.drop, oppAdd: theirs.add,
      gainMe, gainOpp, acceptProb: acceptProb(theirs.gain),
      deltaMe, deltaOpp: delta(zAfter(opp, theirs.outs, theirs.inns), opp.z), why,
    }
  })
  return result
}

export const tradeKey = (give: Player[], get: Player[]) =>
  `${give.map((p) => p.PLAYER_ID).sort((a, b) => a - b).join(',')}>${get.map((p) => p.PLAYER_ID).sort((a, b) => a - b).join(',')}`

/** Boş olmayan alt kümeler (1 ya da 2 elemanlı listeler için) */
const subsets = (xs: Player[]): Player[][] => (xs.length === 2 ? [[xs[0]], [xs[1]], xs] : [xs])

/**
 * Sıralı listeden çeşitli öneriler: daha küçük bir alt takas (aynı oyunculardan) en az aynı kazancı veriyorsa büyüğü elenir;
 * bir oyuncu en fazla MAX_PER_PLAYER öneride görünür.
 */
export interface Diversifiable { key: string; give: Player[]; get: Player[]; gainMe: number }

export function pickDiverse<T extends Diversifiable>(sorted: T[], limit: number): T[] {
  const byKey = new Map(sorted.map((s) => [s.key, s]))
  const seen = new Map<number, number>()
  const out: T[] = []
  for (const s of sorted) {
    if (out.length >= limit) break
    if (s.give.length + s.get.length > 2) {
      const dominated = subsets(s.give).some((g) => subsets(s.get).some((r) => {
        if (g.length === s.give.length && r.length === s.get.length) return false
        const sub = byKey.get(tradeKey(g, r))
        return !!sub && sub.gainMe >= s.gainMe
      }))
      if (dominated) continue
    }
    const ids = [...s.give, ...s.get].map((p) => p.PLAYER_ID)
    if (ids.some((id) => (seen.get(id) ?? 0) >= MAX_PER_PLAYER)) continue
    ids.forEach((id) => seen.set(id, (seen.get(id) ?? 0) + 1))
    out.push(s)
  }
  return out
}
