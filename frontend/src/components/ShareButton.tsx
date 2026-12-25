import { useState } from 'react'

import { shareCard, type CardModel } from '../lib/shareCard'

/** Takası / oylama sonucunu görsel olarak paylaşır (telefonda paylaşım menüsü, bilgisayarda PNG iner). */
export function ShareButton({ model, className = '' }: { model: CardModel; className?: string }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const run = async () => {
    setBusy(true); setMsg('')
    try {
      if (await shareCard(model) === 'downloaded') setMsg('Görsel indirildi.')
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Görsel oluşturulamadı.')
    } finally { setBusy(false) }
  }
  return (
    <span className={`d-inline-flex align-items-center gap-2 ${className}`}>
      <button type="button" className="btn btn-outline-primary" disabled={busy} onClick={run}>{busy ? 'Hazırlanıyor…' : 'Görsel olarak paylaş'}</button>
      <small className="text-secondary" aria-live="polite">{msg}</small>
    </span>
  )
}
