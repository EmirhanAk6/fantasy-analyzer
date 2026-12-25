import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { connectTelegram, unlinkTelegram, useTelegram } from '../api/hooks'

/** Telegram bildirimlerini bağlama. Kurulu değilse hiç görünmez. */
export function TelegramCard({ token }: { token: string }) {
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { data } = useTelegram(token, !!url)
  const qc = useQueryClient()
  if (!data?.available) return null
  const run = (fn: () => Promise<void>) => async () => {
    setBusy(true); setError('')
    try { await fn() } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }
  // Adres önce alınır, sonra bağlantı olarak gösterilir: istekten sonra açılan pencereyi telefonlar engelliyor
  const connect = run(async () => setUrl((await connectTelegram(token)).url))
  const unlink = run(async () => { qc.setQueryData(['telegram', token], await unlinkTelegram(token)); setUrl('') })
  return (
    <div className="card fp-card p-3 mb-4 d-flex flex-row flex-wrap align-items-center gap-3">
      <div className="flex-grow-1" style={{ flexBasis: 260 }}>
        <strong>Telegram bildirimleri{data.linked && <span className="text-success"> açık</span>}</strong>
        <div className="small text-secondary">
          {data.linked || !url ? 'Oylama açılınca, süresi dolarken ve oyuncun sakatlanınca mesaj gelir.'
            : 'Açılan sohbette Başlat\'a dokun. Bağlanması bir dakikayı bulabilir.'}
        </div>
        {error && <div className="small text-danger">{error}</div>}
      </div>
      {data.linked ? <button className="btn btn-outline-secondary" disabled={busy} onClick={unlink}>Kapat</button>
        : url ? <a className="btn btn-accent" href={url} target="_blank" rel="noreferrer">Telegram'da aç</a>
        : <button className="btn btn-accent" disabled={busy} onClick={connect}>Telegram'ı bağla</button>}
    </div>
  )
}
