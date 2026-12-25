import { useState } from 'react'

import { copyCard, type CardModel } from '../lib/shareCard'

/** Takası / oylama sonucunu görsel olarak panoya kopyalar. */
export function ShareButton({ model, className = '' }: { model: CardModel; className?: string }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const run = async () => {
    setBusy(true); setMsg('')
    try {
      await copyCard(model)
      setMsg('Panoya kopyalandı.')
    } catch (e) {
      console.error(e)
      setMsg(e instanceof DOMException ? 'Görsel kopyalanamadı.' : e instanceof Error ? e.message : 'Görsel oluşturulamadı.')
    } finally { setBusy(false) }
  }
  return (
    <span className={`d-inline-flex align-items-center gap-2 ${className}`}>
      <button type="button" className="btn btn-outline-primary" disabled={busy} onClick={run}>{busy ? 'Hazırlanıyor…' : 'Görsel olarak kopyala'}</button>
      <small className="text-secondary" aria-live="polite">{msg}</small>
    </span>
  )
}
