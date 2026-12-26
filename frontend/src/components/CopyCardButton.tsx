import { useState } from 'react'

import { copyCard, type CardModel } from '../lib/shareCard'

type Status = 'idle' | 'busy' | 'done' | 'error'
const LABEL: Record<Status, string> = { idle: 'Kopyala', busy: '…', done: 'Kopyalandı', error: 'Kopyalanamadı' }

/** Kartı tablo görseli olarak panoya kopyalar. */
export function CopyCardButton({ model }: { model: CardModel }) {
  const [status, setStatus] = useState<Status>('idle')

  const run = async () => {
    setStatus('busy')
    try {
      await copyCard(model)
      setStatus('done')
    } catch (e) {
      console.error(e)
      setStatus('error')
    }
    setTimeout(() => setStatus('idle'), 2000)
  }

  return (
    <button type="button" className="btn btn-sm btn-accent flex-shrink-0" disabled={status === 'busy'} onClick={run}
      title="Tabloyu görsel olarak kopyala">
      <span aria-live="polite">{LABEL[status]}</span>
    </button>
  )
}