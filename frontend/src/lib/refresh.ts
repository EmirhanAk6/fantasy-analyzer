import type { LeagueRefreshStatus } from '../api/types'

/** "az önce", "12 dk önce", "3 saat önce", "2 gün önce" */
export function agoText(iso: string | null, now: number): string {
  const t = iso ? Date.parse(iso) : NaN
  if (Number.isNaN(t)) return 'bilinmiyor'
  const min = Math.floor(Math.max(0, now - t) / 60_000)
  if (min < 1) return 'az önce'
  if (min < 60) return `${min} dk önce`
  const hours = Math.floor(min / 60)
  return hours < 24 ? `${hours} saat önce` : `${Math.floor(hours / 24)} gün önce`
}

/** Durumun sorulma aralığı: sıradayken sık, bilgisayar kapalıysa seyrek. */
export function refreshPollMs(s: LeagueRefreshStatus | undefined): number {
  if (s?.status !== 'pending') return 120_000
  return s.publisher_online ? 3000 : 20_000
}

/** Yeniden güncellenebilmesine kalan saniye (durum fetchedAt'te alındı). */
export function retryLeft(s: LeagueRefreshStatus, fetchedAt: number, now: number): number {
  return Math.max(0, Math.ceil(s.retry_in - Math.max(0, now - fetchedAt) / 1000))
}

/** Düğmenin yanındaki açıklama; söylenecek bir şey yoksa null. */
export function refreshNote(s: LeagueRefreshStatus): { text: string; warn: boolean } | null {
  if (!s.publisher_online) {
    return {
      warn: true,
      text: s.status === 'pending'
        ? 'Yayıncı şu an kapalı, son veri gösteriliyor. İsteğin sırada; yayıncı açılınca güncellenecek.'
        : 'Yayıncı şu an kapalı, son veri gösteriliyor.',
    }
  }
  if (s.status === 'pending') return { warn: false, text: "Yahoo'dan alınıyor, genelde bir dakikadan kısa sürer." }
  return s.error ? { warn: true, text: s.error } : null
}
