// Kategori eşik filtresi: "BLK Z ≥ 1 ve AST Z ≥ 0.5" gibi koşullar. Oyuncu hepsini sağlarsa listede kalır.
import type { Cat, Player } from '../api/types'
import { zOf, type StatMode } from './stats'

/** Kategori → en düşük Z. */
export type CatFilters = Partial<Record<Cat, number>>

export const CAT_FILTER_STEPS = [-1, 0, 0.5, 1, 1.5, 2, 3]

/** Sadece bu ligde olan kategorilerin koşulları (kayıtlı filtre başka ligden kalmış olabilir). */
export function activeCatFilters(filters: CatFilters, cats: Cat[]): [Cat, number][] {
  return cats.filter((c) => typeof filters[c] === 'number').map((c) => [c, filters[c] as number])
}

/** Oyuncu tüm koşulları sağlıyor mu? Z seçili görünüme göre (Son 15 Gün → form Z'si). */
export function passesCatFilters(p: Player, active: [Cat, number][], mode: StatMode): boolean {
  return active.every(([c, min]) => zOf(p, c, mode) >= min)
}

export function setCatFilter(filters: CatFilters, cat: Cat, min: number | null): CatFilters {
  const next = { ...filters }
  if (min === null) delete next[cat]
  else next[cat] = min
  return next
}
