// Telefon için ısı şeridi: 9 kategori tek sırada küçük kutucuklarda. Değerler dar sütuna sığacak şekilde kısaltılır.
import type { Cat } from '../api/types'
import { isPct } from './stats'

/** Kısa değer: yüzdeler tam sayı (47%), 100 ve üstü tam sayı (1047), diğerleri tek ondalık; metin yüzdeler de kısaltılır. */
export function stripValue(v: number | string | null | undefined, cat?: Cat): string {
  if (v === null || v === undefined || v === '') return '-'
  if (typeof v === 'string') {
    const m = v.match(/^(-?\d+(?:[.,]\d+)?)%$/)
    if (m) return `${Math.round(Number(m[1].replace(',', '.')))}%`
    const n = Number(v)
    return Number.isFinite(n) && v.trim() !== '' ? stripValue(n, cat) : v
  }
  if (!Number.isFinite(v)) return '-'
  if (cat && isPct(cat) && Math.abs(v) <= 1) return `${Math.round(v * 100)}%`
  if (Math.abs(v) >= 100) return String(Math.round(v))
  if (Number.isInteger(v)) return String(v)
  return v.toFixed(1)
}

/** Lig sırasından ısı tonu: 1. ve son iki kademe, ilk/son üçte bir hafif ton. */
export function rankHeat(rank: number, n: number): string {
  if (!rank || !n) return ''
  const third = Math.ceil(n / 3)
  if (rank === 1) return 'fp-heat-p2'
  if (rank <= third) return 'fp-heat-p1'
  if (rank === n) return 'fp-heat-n2'
  if (rank > n - third) return 'fp-heat-n1'
  return ''
}

/** Lig sırası değişimine göre ton (takas öneri kartı): 2+ sıra yükseliş en koyu yeşil, düşüş kırmızı, değişmezse renksiz */
export function rankMoveHeat(before: number, after: number): string {
  const d = before - after
  if (d >= 2) return 'fp-heat-p2'
  if (d === 1) return 'fp-heat-p1'
  if (d === -1) return 'fp-heat-n1'
  if (d <= -2) return 'fp-heat-n2'
  return ''
}
