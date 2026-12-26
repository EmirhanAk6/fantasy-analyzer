// Pozisyon uygunluğu ve kadro yerleri (saf fonksiyonlar). Oyuncunun POSITION'ı Yahoo'dan ("PG,SG,SF"),
// orada bulunamadıysa NBA'den ("G", "F-C") gelir.
import type { Player } from '../api/types'
import type { RosterSlots } from './stats'

export type Pos = 'PG' | 'SG' | 'SF' | 'PF' | 'C'
export const POSITIONS: Pos[] = ['PG', 'SG', 'SF', 'PF', 'C']

/** NBA pozisyonu kaba olduğundan G iki guard'a, F iki forvete de uygun sayılır */
const PARTS: Record<string, Pos[]> = {
  PG: ['PG'], SG: ['SG'], SF: ['SF'], PF: ['PF'], C: ['C'], G: ['PG', 'SG'], F: ['SF', 'PF'],
  GUARD: ['PG', 'SG'], FORWARD: ['SF', 'PF'], CENTER: ['C'],
}
const cache = new WeakMap<Player, Set<Pos>>()
/** Oyuncunun oynayabildiği pozisyonlar; bilinmiyorsa boş (sadece Util) */
export function positionsOf(p: Player): Set<Pos> {
  let out = cache.get(p)
  if (!out) {
    out = new Set(String(p.POSITION || '').toUpperCase().split(/[-/ ,]+/).flatMap((x) => PARTS[x] ?? []))
    cache.set(p, out)
  }
  return out
}

/** Kadro yeri → oraya konabilen pozisyonlar; listede olmayan yer (Util) herkese açık */
const SLOT_FITS: Record<string, Pos[]> = { PG: ['PG'], SG: ['SG'], G: ['PG', 'SG'], SF: ['SF'], PF: ['PF'], F: ['SF', 'PF'], C: ['C'] }
export const fitsSlot = (pos: Set<Pos>, slot: string) => !SLOT_FITS[slot] || SLOT_FITS[slot].some((x) => pos.has(x))

/** Standart 9-cat başlangıç yerleri (lig ayarı bilinmiyorsa) */
export const STARTING_SLOTS = ['PG', 'SG', 'G', 'SF', 'PF', 'F', 'C', 'C', 'UTIL', 'UTIL']

/** Ligin başlangıç yerleri (BN/IL hariç). Lig ayarı yoksa standart 10 yer. */
export function startingSlots(slots: RosterSlots | null | undefined): string[] {
  if (!slots?.positions?.length) return [...STARTING_SLOTS]
  return slots.positions.map((s) => s.toUpperCase()).filter((s) => !/^(BN|IL\+?|IR\+?|NA)$/.test(s))
}

/** Oyuncuları sırayla yerlere dizer (artıran yol: üstteki oyuncu alttaki yüzünden çıkmaz). Yer → oyuncu sırası, boşsa -1. */
export function assignSlots(players: Player[], slots: string[]): number[] {
  const pos = players.map(positionsOf)
  const owner = slots.map(() => -1)
  const assign = (pi: number, seen: boolean[]): boolean => {
    for (let si = 0; si < slots.length; si++) {
      if (seen[si] || !fitsSlot(pos[pi], slots[si])) continue
      seen[si] = true
      if (owner[si] === -1 || assign(owner[si], seen)) {
        owner[si] = pi
        return true
      }
    }
    return false
  }
  for (let pi = 0, n = 0; pi < players.length && n < slots.length; pi++) if (assign(pi, slots.map(() => false))) n++
  return owner
}

/** Kadronun doldurabildiği başlangıç yeri sayısı */
export const filledSlots = (roster: Player[], slots: string[] = STARTING_SLOTS) => assignSlots(roster, slots).filter((i) => i >= 0).length

/** Seçilen pozisyonlardan en az birini oynayabiliyor mu */
export const playsAny = (p: Player, wanted: Pos[]) => { const pos = positionsOf(p); return wanted.some((x) => pos.has(x)) }
