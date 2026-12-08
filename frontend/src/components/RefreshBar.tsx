import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { requestLeagueRefresh, useLeagueRefresh } from '../api/hooks'
import { agoText, refreshNote, retryLeft } from '../lib/refresh'

const LEAGUE_QUERIES = ['players', 'teams', 'matchups', 'league']

/** Yayındaki site: ligin son güncellenme zamanı ve bilgisayardaki yayıncıyı tetikleyen "Güncelle" düğmesi. */
export function RefreshBar({ leagueId }: { leagueId: string }) {
  const queryClient = useQueryClient()
  const { data, error, dataUpdatedAt } = useLeagueRefresh(leagueId)
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState('')
  const [now, setNow] = useState(Date.now)

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 5000)
    return () => window.clearInterval(t)
  }, [])

  // Yeni veri geldi: sayfadaki tablolar yenilenir
  const refreshedAt = data?.refreshed_at
  const last = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    if (refreshedAt === undefined) return
    if (last.current !== undefined && last.current !== refreshedAt) {
      for (const key of LEAGUE_QUERIES) queryClient.invalidateQueries({ queryKey: [key, leagueId] })
    }
    last.current = refreshedAt
  }, [refreshedAt, leagueId, queryClient])

  if (!data) return error ? <div className="text-secondary small mb-3">Güncelleme durumu alınamadı.</div> : null

  const send = async () => {
    setSending(true)
    setSendError('')
    try {
      const status = await requestLeagueRefresh(leagueId)
      await queryClient.cancelQueries({ queryKey: ['leagueRefresh', leagueId] })
      queryClient.setQueryData(['leagueRefresh', leagueId], status)
    } catch (e) {
      setSendError(e instanceof Error ? e.message : 'İstek gönderilemedi.')
    } finally {
      setSending(false)
    }
  }

  const clock = Math.max(now, dataUpdatedAt)
  const busy = sending || data.status === 'pending'
  const queued = data.status === 'pending' && !data.publisher_online
  const wait = retryLeft(data, dataUpdatedAt, clock)
  const note = sendError ? { text: sendError, warn: true } : refreshNote(data)
  return (
    <div className="d-flex flex-wrap align-items-center gap-2 mb-3 small">
      <span className="text-secondary"
        title={data.refreshed_at ? new Date(data.refreshed_at).toLocaleString('tr-TR') : undefined}>
        Son güncelleme: {agoText(data.refreshed_at, clock)}
      </span>
      <button className="btn btn-sm btn-accent" onClick={send} disabled={busy || wait > 0}
        title="Kadroları ve eşleşmeleri Yahoo'dan yeniden al">
        {busy && !queued && <span className="spinner-border spinner-border-sm me-1" aria-hidden="true" />}
        {queued ? 'Sırada' : busy ? 'Güncelleniyor…' : 'Güncelle'}
      </button>
      {!busy && wait > 0 && <span className="text-secondary">{wait} sn sonra tekrar güncellenebilir</span>}
      <span role="status" className={note?.warn ? 'text-warning-emphasis' : 'text-secondary'}>{note?.text}</span>
    </div>
  )
}
