// Serbest oyuncu önerisi: "X'i bırak, Y'yi al" değişikliğinin haftalık kategori kazanma ihtimallerine etkisi (saf fonksiyonlar).
import type { Cat, MatchupTeam, Player, RosterSlots } from '../api/types'
import { catOdds, duel, projectTeam, type TeamProjection } from './projection'
import { addDays, playerGames, todayEt, type TeamSchedule } from './schedule'
import { countsForTeam, DEFAULT_INCLUSION, FREE_AGENT, rosterCapacity, type Inclusion } from './stats'
import { tradeValue, type Weights } from './tradeSuggest'

/** Uzun vadede en fazla bu kadar oyuncu değeri (Z toplamı) kaybettiren değişiklik önerilir: iyi oyuncu bir haftalık maç için bırakılmaz. */
export const MAX_LONG_TERM_LOSS = 1.5
const MIN_GAIN = 0.02
const DROP_POOL = 7
const ADD_POOL = 45

export interface PickupOptions {
  players: Player[]
  team: string
  /** Haftanın kategori sütunları (Yahoo adlarıyla) */
  catNames: string[]
  cats: Cat[]
  sched: TeamSchedule
  days: string[]
  slots: string[]
  now: Date
  /** Bu hafta: iki takımın şu anki değerleri. Yoksa (gelecek hafta) rakip ligin ortalama takımıdır. */
  me?: MatchupTeam
  opp?: MatchupTeam
  weights: Weights
  untouchable?: number[]
  rosterSize?: number
  rosterSlots?: RosterSlots | null
  inclusion?: Inclusion
  limit?: number
}

export interface PickupCat { cat: Cat; before: number; after: number }
export interface Pickup {
  add: Player
  /** null: kadroda boş yer var */
  drop: Player | null
  /** Öncelik ağırlıklı beklenen kategori kazancı */
  gain: number
  /** Kadroya sığan maç sayısındaki değişim */
  games: number
  addGames: number
  winBefore: number
  winAfter: number
  /** Kazanma ihtimali en çok değişen kategoriler (büyükten küçüğe) */
  cats: PickupCat[]
  /** Kalan sezon oyuncu değerindeki değişim (boş yere eklemede null) */
  longTerm: number | null
}

const EMPTY: MatchupTeam = { team_key: '', name: '', stats: {}, wins: 0, ties: 0 }

function average(list: TeamProjection[], cats: Cat[]): TeamProjection {
  const out: TeamProjection = { cats: {}, gamesLeft: list.reduce((s, t) => s + t.gamesLeft, 0) / Math.max(list.length, 1) }
  for (const c of cats) {
    const xs = list.map((t) => t.cats[c]).filter((x) => !!x)
    if (xs.length) out.cats[c] = { cur: null, mean: xs.reduce((s, x) => s + x.mean, 0) / xs.length, var: xs.reduce((s, x) => s + x.var, 0) / xs.length }
  }
  return out
}

export function suggestPickups(o: PickupOptions): Pickup[] {
  const inc = o.inclusion ?? DEFAULT_INCLUSION
  const roster = o.players.filter((p) => p.FANTASY_TEAM === o.team)
  if (!roster.length) return []
  // Yahoo'da eklenen oyuncu en erken ertesi günden itibaren sayılır (bugün başlayan maçlar kilitli)
  const start = [addDays(todayEt(o.now), 1), o.days[0]].sort()[1]
  const project = (me: MatchupTeam, list: Player[], add?: Player, drop?: Player | null) =>
    projectTeam(me, list, o.sched, o.days, o.slots, o.now, o.catNames, (p, day) =>
      p === add ? day >= start : p === drop ? day < start : true, o.rosterSlots?.active)
  const teamNames = [...new Set(o.players.map((p) => p.FANTASY_TEAM))].filter((t) => t && t !== FREE_AGENT && t !== o.team)
  const opp = o.opp
    ? project(o.opp, o.players.filter((p) => p.FANTASY_TEAM === o.opp!.name))
    : average(teamNames.map((t) => project(EMPTY, o.players.filter((p) => p.FANTASY_TEAM === t))), o.cats)
  const mine = o.me ?? EMPTY
  const before = project(mine, roster)
  const base = duel(before, opp)

  const value = (p: Player) => tradeValue(p, o.cats, 'ros')
  const gamesFrom = (p: Player) => playerGames(p, o.sched, o.days, o.now).filter((g) => !g.out && g.date >= start).length
  const free = o.players.filter((p) => p.FANTASY_TEAM === FREE_AGENT)
    .map((p) => ({ p, v: value(p), g: gamesFrom(p) })).filter((x) => x.g > 0)
    // Maç sayısı ve değer birlikte: ortalama serbest oyuncu (Z ≈ −4) da maçıyla katkı verir
    .sort((a, b) => b.g * (b.v + 6) - a.g * (a.v + 6)).slice(0, ADD_POOL)
  const untouchable = new Set(o.untouchable ?? [])
  const room = o.rosterSize ? roster.length < rosterCapacity(roster, o.rosterSize, o.rosterSlots ?? null, inc) : false
  const drops: (Player | null)[] = room ? [null] : roster
    // Uzun süreli sakat IL'de durur; bırakılması yer açmaz
    .filter((p) => !untouchable.has(p.PLAYER_ID) && countsForTeam(p, inc))
    .sort((a, b) => value(a) - value(b)).slice(0, DROP_POOL)

  const best = new Map<number, Pickup>()
  for (const { p: add, v, g } of free) {
    for (const drop of drops) {
      const longTerm = drop ? v - value(drop) : null
      if (longTerm !== null && longTerm < -MAX_LONG_TERM_LOSS) continue
      const after = project(mine, [...roster, add], add, drop)
      let gain = 0
      const cats: PickupCat[] = []
      for (const c of o.cats) {
        const a = after.cats[c], b = before.cats[c], x = opp.cats[c]
        if (!a || !x) continue
        const oa = catOdds(c, a, x)
        const ob = b ? catOdds(c, b, x) : { win: 0, tie: 0, lose: 1 }
        const delta = oa.win + oa.tie / 2 - ob.win - ob.tie / 2
        gain += (o.weights[c] ?? 1) * delta
        cats.push({ cat: c, before: ob.win + ob.tie / 2, after: oa.win + oa.tie / 2 })
      }
      const prev = best.get(add.PLAYER_ID)
      if (gain < MIN_GAIN || (prev && prev.gain >= gain)) continue
      const after2 = duel(after, opp)
      best.set(add.PLAYER_ID, {
        add, drop, gain, addGames: g, longTerm, games: Math.round(after.gamesLeft - before.gamesLeft),
        winBefore: base.match.win, winAfter: after2.match.win,
        cats: cats.filter((c) => Math.abs(c.after - c.before) >= 0.01).sort((a, b) => Math.abs(b.after - b.before) - Math.abs(a.after - a.before)),
      })
    }
  }
  return [...best.values()].sort((a, b) => b.gain - a.gain).slice(0, o.limit ?? 12)
}
