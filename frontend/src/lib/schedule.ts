// NBA takvimi: hafta günleri, oyuncunun kalan maçları ve günlük kadro dizilişi (saf fonksiyonlar).
// Günler ABD Doğu saatine göredir (Yahoo'nun günü). Hafta pazartesi–pazar.
import type { Cat, Player, ScheduleGame } from '../api/types'
import { currentZ, DEFAULT_CATS } from './stats'
import { assignSlots } from './positions'


export interface TeamGame { date: string; opp: string; home: boolean; start: string; /** Arka arkaya 2. gece */ b2b: boolean }
/** NBA takımı → sıralı maçları */
export type TeamSchedule = Map<string, TeamGame[]>

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Bugün, ABD Doğu saatiyle (Yahoo'da gün o saatte değişir). */
export function todayEt(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

/** Haftanın günleri (pazartesi–pazar). offset: 0 bu hafta, 1 gelecek hafta. */
export function weekDays(today: string, offset = 0): string[] {
  const dow = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7
  const monday = addDays(today, -dow + 7 * offset)
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i))
}

export function byTeam(games: ScheduleGame[]): TeamSchedule {
  const out: TeamSchedule = new Map()
  const add = (team: string, g: Omit<TeamGame, 'b2b'>) => {
    const list = out.get(team) ?? []
    if (!out.has(team)) out.set(team, list)
    list.push({ ...g, b2b: list.length > 0 && addDays(list[list.length - 1].date, 1) === g.date })
  }
  for (const [date, home, away, start] of [...games].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    add(home, { date, opp: away, home: true, start })
    add(away, { date, opp: home, home: false, start })
  }
  return out
}

const GAME_MS = 2.5 * 3600_000

/** Maçın oynanmamış payı: 1 = başlamadı, 0 = bitti (başlangıçtan ~2,5 saat sonra). Saat bilinmiyorsa bugünkü maç oynanmamış sayılır. */
export function unplayedShare(g: { date: string; start: string }, now: Date): number {
  const start = Date.parse(g.start)
  if (Number.isNaN(start)) return g.date < todayEt(now) ? 0 : 1
  return Math.min(1, Math.max(0, 1 - (now.getTime() - start) / GAME_MS))
}

export interface PlayerGame extends TeamGame {
  /** Oynanmamış pay (bitmiş maç 0) */
  left: number
  /** Sakatlık yüzünden kaçırması bekleniyor */
  out: boolean
}

/** Oyuncunun kaçırması beklenen, bugünden itibaren ilk maç sayısı. Gün gün belirsizler (Day-To-Day) oynar sayılır.
 *  Yahoo'da IL yerinde duran, dönüş tarihi ne olursa olsun sayılmaz: oynaması için aktif kadroya alınması gerekir.
 *  Aktif kadroda duran Out ise (sezonu kapatan hariç) sıradaki maçından itibaren oynar sayılır; yeri bilinmiyorsa sakatlık raporuna göre. */
export function gamesOut(p: Player): number {
  if (p.ON_IL) return Infinity
  const s = String(p.INJ_STATUS || '').toLowerCase()
  if (!s) return 0
  if (s.includes('season')) return Infinity
  if (p.ON_IL === false) return 0
  if (!s.startsWith('out')) return 0
  return Math.max(1, p.INJ_GAMES_LEFT ?? Math.round(Number(p.GP_MISSED_INJ) || 0))
}

/** Oyuncunun verilen günlerdeki maçları. */
export function playerGames(p: Player, sched: TeamSchedule, days: string[], now: Date): PlayerGame[] {
  const all = sched.get(String(p.TEAM_ABBREVIATION || '')) ?? []
  const today = todayEt(now)
  const missing = gamesOut(p)
  let upcoming = 0
  const out: PlayerGame[] = []
  const last = days[days.length - 1]
  for (const g of all) {
    if (g.date > last) break
    const left = unplayedShare(g, now)
    const isUpcoming = g.date >= today && left > 0
    const skip = isUpcoming && upcoming < missing
    if (isUpcoming) upcoming++
    if (g.date >= days[0]) out.push({ ...g, left, out: skip })
  }
  return out
}

/** Sakat oyuncunun kaçıracağı son maçın günü (sonrasında kadroya döner); sakat değilse '', takvimde dönüşü yoksa null. */
export function lastMissedDay(p: Player, sched: TeamSchedule, now: Date): string | null {
  const missing = gamesOut(p)
  if (!missing) return ''
  const today = todayEt(now)
  const upcoming = (sched.get(String(p.TEAM_ABBREVIATION || '')) ?? []).filter((g) => g.date >= today && unplayedShare(g, now) > 0)
  return upcoming[missing - 1]?.date ?? null
}

/** Öncelik sırasındaki oyunculardan başlangıç yerine girenler. */
export const lineup = (players: Player[], slots: string[]): Set<number> =>
  new Set(assignSlots(players, slots).filter((i) => i >= 0).map((i) => players[i].PLAYER_ID))

export interface DayPlan {
  day: string
  /** O gün maçı olan (sakat olmayan) oyuncular, Z'ye göre */
  playing: Player[]
  starters: Set<number>
  /** Boş kalan başlangıç yeri */
  empty: number
  /** Maçı olduğu hâlde yedekte kalan */
  benched: Player[]
}

export interface WeekPlan {
  days: DayPlan[]
  games: Map<number, PlayerGame[]>
  /** Sakatlık hariç toplam maç / kadroya sığan maç */
  total: number
  usable: number
}

/** Oyuncu o gün kadroda mı (hafta ortasında bırakılan / eklenen oyuncular için) */
export type ActiveOn = (p: Player, day: string) => boolean
const always: ActiveOn = () => true

/**
 * Fantazi kadrosunun haftası: her gün maçı olanlar Z sırasıyla uygun yerlere dizilir.
 * `limit`: aktif kadro yeri (başlangıç + BN). O gün oynayabilecek oyuncu bundan fazlaysa (IL'den dönen, IL'deki Day-To-Day)
 * en düşük Z'liler dizilmez: IL'dekinin oynaması için birinin bırakılması ya da onun IL'de kalması gerekir.
 */
export function weekPlan(roster: Player[], sched: TeamSchedule, days: string[], slots: string[], now: Date, cats: Cat[] = DEFAULT_CATS, active: ActiveOn = always, limit?: number | null): WeekPlan {
  const sorted = [...roster].sort((a, b) => currentZ(b, [], 'avg', cats) - currentZ(a, [], 'avg', cats))
  const games = new Map(sorted.map((p) => [p.PLAYER_ID, playerGames(p, sched, days, now).filter((g) => active(p, g.date))]))
  const today = todayEt(now)
  const missedUntil = new Map(sorted.map((p) => [p.PLAYER_ID, lastMissedDay(p, sched, now)]))
  /** O gün aktif kadroya sığanlar; geçmiş günlerin gerçek kadrosu bilinmediğinden onlarda sınır yok */
  const onRoster = (day: string): Set<number> | null => {
    if (!limit || day < today) return null
    return new Set(sorted.filter((p) => {
      const until = missedUntil.get(p.PLAYER_ID)
      return active(p, day) && until !== null && until! < day
    }).slice(0, limit).map((p) => p.PLAYER_ID))
  }
  const plans = days.map((day): DayPlan => {
    const playing = sorted.filter((p) => games.get(p.PLAYER_ID)!.some((g) => g.date === day && !g.out))
    const fits = onRoster(day)
    const starters = lineup(fits ? playing.filter((p) => fits.has(p.PLAYER_ID)) : playing, slots)
    return { day, playing, starters, empty: slots.length - starters.size, benched: playing.filter((p) => !starters.has(p.PLAYER_ID)) }
  })
  return {
    days: plans, games,
    total: plans.reduce((s, d) => s + d.playing.length, 0),
    usable: plans.reduce((s, d) => s + d.starters.size, 0),
  }
}

/** Şu an Out olanlar dönmezse kalan maç: bugünkü sağlam kadroyla her gün en iyi diziliş (hafta boyunca elle dizilebilecek sayı). */
export function healthyGamesLeft(roster: Player[], sched: TeamSchedule, days: string[], slots: string[], now: Date, cats: Cat[] = DEFAULT_CATS, limit?: number | null): number {
  const plan = weekPlan(roster.filter((p) => gamesOut(p) === 0), sched, days, slots, now, cats, always, limit)
  return plan.days.reduce((sum, d) => sum + [...d.starters].reduce((s, id) => s + plan.games.get(id)!.find((g) => g.date === d.day)!.left, 0), 0)
}

const DAY_FMT = new Intl.DateTimeFormat('tr-TR', { weekday: 'short', timeZone: 'UTC' })
const DATE_FMT = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', timeZone: 'UTC' })
export const dayName = (day: string) => DAY_FMT.format(new Date(`${day}T12:00:00Z`))
export const dayDate = (day: string) => DATE_FMT.format(new Date(`${day}T12:00:00Z`))
