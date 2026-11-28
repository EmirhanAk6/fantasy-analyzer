import { useEffect, useState } from 'react'

import { useLeagueRequest } from '../api/hooks'
import { Alert } from '../components/Badges'

const SLOW_MS = 90_000

/** Yayında olmayan lig: istek gönderilir, lig hazırlanınca onReady çağrılır. */
export function LeagueRequestView({ leagueId, onReady, onBack }: {
  leagueId: string; onReady: () => void; onBack: () => void
}) {
  const req = useLeagueRequest(leagueId)
  const status = req.data?.status
  const [slow, setSlow] = useState(false)

  useEffect(() => {
    if (status === 'ready') onReady()
  }, [status, onReady])
  useEffect(() => {
    setSlow(false)
    const t = window.setTimeout(() => setSlow(true), SLOW_MS)
    return () => window.clearTimeout(t)
  }, [leagueId])

  const back = <button className="btn btn-outline-secondary btn-sm mt-3" onClick={onBack}>← Başka lig aç</button>

  if (req.error) {
    return <div className="mx-auto py-4" style={{ maxWidth: 640 }}><Alert>{req.error.message}</Alert>{back}</div>
  }
  if (status === 'error') {
    return (
      <div className="mx-auto py-4" style={{ maxWidth: 640 }}>
        <Alert>{req.data?.error ?? 'Lig açılamadı.'}</Alert>
        <div className="text-secondary small">Lig ID'sini kontrol et. Özel (private) liglerin verisi bu sitede gösterilemez.</div>
        {back}
      </div>
    )
  }
  return (
    <div className="mx-auto py-4 text-center" style={{ maxWidth: 640 }}>
      <div className="spinner-border text-warning mb-3" role="status" aria-hidden="true" />
      <h2 className="h5">Lig {leagueId} hazırlanıyor…</h2>
      <p className="text-secondary small mb-1">
        Kadrolar ve eşleşmeler Yahoo'dan alınıyor. Bu genelde bir dakikadan kısa sürer.
        {req.data?.queue && req.data.queue > 1 ? ` Sıradaki ${req.data.queue - 1} ligden sonra.` : ''}
      </p>
      {slow && (
        <p className="text-warning small">
          Beklenenden uzun sürüyor: veriyi gönderen bilgisayar şu an kapalı olabilir. Lig sırada kalır;
          bu sayfayı açık bırakabilir ya da adresi kaydedip daha sonra tekrar açabilirsin.
        </p>
      )}
      {back}
    </div>
  )
}
