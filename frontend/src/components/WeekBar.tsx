import { useEffect, useState } from 'react'

/** Lig adı + hafta seçici (Eşleşmeler ve Karşılaştır sekmelerinde). week '' = güncel hafta. */
export function WeekBar({ leagueName, week, setWeek, currentWeek, updatedAt, onRefresh, submitText = 'Yenile' }: {
  leagueName: string
  week: string
  setWeek: (w: string) => void
  currentWeek: string | null
  updatedAt: number
  onRefresh: () => void
  /** Yayındaki sitede "Göster": veriyi yenileyen düğme RefreshBar'da */
  submitText?: string
}) {
  const [input, setInput] = useState(week)
  useEffect(() => setInput(week), [week])

  const shift = (d: number) => {
    const base = parseInt(input, 10) || parseInt(currentWeek ?? '', 10) || 1
    setWeek(String(Math.max(1, base + d)))
  }
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const w = input.trim()
    if (w === week) onRefresh()
    else setWeek(/^\d+$/.test(w) ? w : '')
  }

  return (
    <div className="card fp-card mb-4">
      <div className="card-body py-2 d-flex flex-wrap align-items-center justify-content-between gap-2">
        <div className="fw-bold">
          📅 {leagueName}{' '}
          {currentWeek && <small className="text-secondary fw-normal">· {currentWeek}. hafta{!week && ' (güncel)'}</small>}
        </div>
        <form className="d-flex flex-wrap align-items-center gap-2" onSubmit={submit}>
          <div className="input-group input-group-sm" style={{ width: 150 }}>
            <button className="btn btn-outline-secondary" type="button" title="Önceki hafta" onClick={() => shift(-1)}>‹</button>
            <input className="form-control text-center" placeholder="Bu hafta" inputMode="numeric"
              value={input} onChange={(e) => setInput(e.target.value)} aria-label="Hafta" />
            <button className="btn btn-outline-secondary" type="button" title="Sonraki hafta" onClick={() => shift(1)}>›</button>
          </div>
          <button className="btn btn-sm btn-primary" type="submit">{submitText}</button>
          {week && <button className="btn btn-sm btn-outline-secondary" type="button" onClick={() => setWeek('')}>Bu hafta</button>}
          {updatedAt > 0 && <small className="text-secondary">Güncellendi: {new Date(updatedAt).toLocaleTimeString('tr-TR')}</small>}
        </form>
      </div>
    </div>
  )
}
