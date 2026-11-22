// Kategori eşik filtresi: maç başı ortalamaya göre ("BLK ≥ 1.5", "TOV ≤ 2", "PTS ≥ 10 ve PTS ≤ 20" gibi).
// Oyuncu tüm koşulları sağlarsa listede kalır.
import type { Cat, Player } from '../api/types'
import { catVal, isPct, type StatMode } from './stats'

export type CatOp = '>=' | '<='

/** Tek koşul. Değer gösterim biriminde: yüzdeler 0-100, diğerleri maç başı. */
export interface CatCondition {
  cat: Cat
  op: CatOp
  value: number
}

export const OP_LABEL: Record<CatOp, string> = { '>=': '≥', '<=': '≤' }

/** Düşük olması iyi olan kategoriler: yeni koşulda varsayılan yön ≤. */
export const LOWER_IS_BETTER: Cat[] = ['TOV']

export const defaultOp = (cat: Cat): CatOp => (LOWER_IS_BETTER.includes(cat) ? '<=' : '>=')

/** Eşiğin karşılaştırıldığı maç başı ortalama (Son 15 Gün görünümünde son 15 günün ortalaması), gösterim biriminde. */
export function avgForFilter(p: Player, cat: Cat, mode: StatMode): number {
  const v = catVal(p, cat, mode === 'l15' ? 'l15' : 'avg')
  return isPct(cat) ? v * 100 : v
}

/**
 * Kayıtlı değeri koşul listesine çevirir. Önceki sürüm `{kategori: eşik}` nesnesi tutuyordu;
 * o da varsayılan yönle taşınır. Bozuk kayıtlar atlanır.
 */
export function normalizeConditions(raw: unknown): CatCondition[] {
  if (Array.isArray(raw)) {
    return raw.filter((c): c is CatCondition =>
      !!c && typeof c.cat === 'string' && (c.op === '>=' || c.op === '<=') && Number.isFinite(c.value))
  }
  if (raw && typeof raw === 'object') {
    return Object.entries(raw as Record<string, unknown>)
      .filter(([, v]) => typeof v === 'number' && Number.isFinite(v))
      .map(([cat, v]) => ({ cat: cat as Cat, op: defaultOp(cat as Cat), value: v as number }))
  }
  return []
}

/** Sadece bu ligde olan kategorilerin koşulları (kayıt başka ligden kalmış olabilir), ligin kategori sırasıyla. */
export function activeConditions(conds: CatCondition[], cats: Cat[]): CatCondition[] {
  return cats.flatMap((c) => conds.filter((x) => x.cat === c))
}

/** Oyuncu tüm koşulları sağlıyor mu? */
export function passesCatFilters(p: Player, conds: CatCondition[], mode: StatMode): boolean {
  return conds.every(({ cat, op, value }) => {
    const v = avgForFilter(p, cat, mode)
    return op === '<=' ? v <= value : v >= value
  })
}

/** Koşul ekler; aynı kategori + yönde koşul varsa yenisi onun yerini alır (aralık için iki yön birlikte olabilir). */
export function addCondition(conds: CatCondition[], c: CatCondition): CatCondition[] {
  if (!Number.isFinite(c.value)) return conds
  return [...conds.filter((x) => !(x.cat === c.cat && x.op === c.op)), c]
}

export function removeCondition(conds: CatCondition[], c: CatCondition): CatCondition[] {
  return conds.filter((x) => !(x.cat === c.cat && x.op === c.op))
}

/** Rozette gösterim: "BLK ≥ 1.5", "FG% ≥ 48%", "TOV ≤ 2". */
export function conditionLabel(label: string, c: CatCondition): string {
  return `${label} ${OP_LABEL[c.op]} ${c.value}${isPct(c.cat) ? '%' : ''}`
}
