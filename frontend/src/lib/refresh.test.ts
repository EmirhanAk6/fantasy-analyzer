import { describe, expect, it } from 'vitest'

import type { LeagueRefreshStatus } from '../api/types'
import { agoText, refreshNote, refreshPollMs, retryLeft } from './refresh'

const now = Date.parse('2026-12-08T18:00:00Z')
const status = (over: Partial<LeagueRefreshStatus> = {}): LeagueRefreshStatus => ({
  league_id: '1', status: 'idle', error: null, refreshed_at: null, retry_in: 0, publisher_online: true, ...over,
})

describe('güncelle düğmesi', () => {
  it('son güncelleme metni', () => {
    expect(agoText('2026-12-08T17:59:30+00:00', now)).toBe('az önce')
    expect(agoText('2026-12-08T18:00:30+00:00', now)).toBe('az önce') // saat farkı eksiye düşmez
    expect(agoText('2026-12-08T17:48:00+00:00', now)).toBe('12 dk önce')
    expect(agoText('2026-12-08T15:00:00+00:00', now)).toBe('3 saat önce')
    expect(agoText('2026-12-06T15:00:00+00:00', now)).toBe('2 gün önce')
    expect(agoText(null, now)).toBe('bilinmiyor')
  })

  it('sorma aralığı', () => {
    expect(refreshPollMs(undefined)).toBe(120_000)
    expect(refreshPollMs(status({ status: 'pending' }))).toBe(3000)
    expect(refreshPollMs(status({ status: 'pending', publisher_online: false }))).toBe(20_000)
  })

  it('bekleme süresi geri sayar', () => {
    expect(retryLeft(status({ retry_in: 90 }), now, now + 30_000)).toBe(60)
    expect(retryLeft(status({ retry_in: 90 }), now, now + 300_000)).toBe(0)
  })

  it('açıklama', () => {
    expect(refreshNote(status())).toBeNull()
    expect(refreshNote(status({ status: 'pending' }))?.warn).toBe(false)
    expect(refreshNote(status({ publisher_online: false }))?.text).toBe('Yayıncı şu an kapalı, son veri gösteriliyor.')
    expect(refreshNote(status({ status: 'pending', publisher_online: false }))?.text).toContain('sırada')
    expect(refreshNote(status({ status: 'error', error: 'olmadı' }))).toEqual({ warn: true, text: 'olmadı' })
  })
})
