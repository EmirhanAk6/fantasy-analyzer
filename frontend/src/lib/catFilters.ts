// Kategori eşik filtresi: maç başı ortalamaya göre ("BLK ≥ 1.5 ve FG% ≥ 48 ve TOV ≤ 2" gibi).
// Oyuncu tüm koşulları sağlarsa listede kalır.
import type { Cat, Player } from '../api/types'
import { catVal, isPct, type StatMode } from './stats'

/** Kategori → eşik (gösterim biriminde: yüzdeler 0-100, diğerleri maç başı). */
export type CatFilters = Partial<Record<Cat, number>>

/** Düşük olması iyi olan kategoriler: eşik üst sınırdır (≤). */
export const LOWER_IS_BETTER: Cat[] = ['TOV']

export const catOp = (cat: Cat) => (LOWER_IS_BETTER.includes(cat) ? '≤' : '≥')

/** Eşiğin karşılaştırıldığı maç başı ortalama (Son 15 Gün görünümünde son 15 günün ortalaması), gösterim biriminde. */
export function avgForFilter(p: Player, cat: Cat, mode: StatMode): number {
  const v = catVal(p, cat, mode === 'l15' ? 'l15' : 'avg')
  return isPct(cat) ? v * 100 : v
}

/** Sadece bu ligde olan kategorilerin koşulları (kayıtlı filtre başka ligden kalmış olabilir). */
export function activeCatFilters(filters: CatFilters, cats: Cat[]): [Cat, number][] {
  return cats.filter((c) => typeof filters[c] === 'number').map((c) => [c, filters[c] as number])
}

/** Oyuncu tüm koşulları sağlıyor mu? */
export function passesCatFilters(p: Player, active: [Cat, number][], mode: StatMode): boolean {
  return active.every(([c, limit]) => {
    const v = avgForFilter(p, c, mode)
    return LOWER_IS_BETTER.includes(c) ? v <= limit : v >= limit
  })
}

export function setCatFilter(filters: CatFilters, cat: Cat, limit: number | null): CatFilters {
  const next = { ...filters }
  if (limit === null || !Number.isFinite(limit)) delete next[cat]
  else next[cat] = limit
  return next
}

/** Rozette gösterim: "BLK ≥ 1.5", "FG% ≥ 48%", "TOV ≤ 2". */
export function filterLabel(label: string, cat: Cat, limit: number): string {
  return `${label} ${catOp(cat)} ${limit}${isPct(cat) ? '%' : ''}`
}
