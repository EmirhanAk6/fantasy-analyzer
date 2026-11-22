import { useState } from 'react'

import type { Cat } from '../api/types'
import { activeCatFilters, CAT_FILTER_STEPS, setCatFilter, type CatFilters } from '../lib/catFilters'
import { CAT_LABEL, CAT_TITLE, MODES } from '../lib/stats'
import { useAppState } from '../state'

export function PuntFilters() {
  const { punts, togglePunt, cats } = useAppState()
  return (
    <div className="d-flex flex-wrap align-items-center gap-1">
      <strong className="me-1 text-danger" title="Seçilen kategoriler Z-skora katılmaz">Punt (Yok Say):</strong>
      {cats.map((c) => (
        <button key={c} className={`btn btn-sm btn-outline-danger ${punts.includes(c) ? 'active' : ''}`} onClick={() => togglePunt(c)}
          title={CAT_TITLE[c]}>
          {CAT_LABEL[c]}
        </button>
      ))}
    </div>
  )
}

export function ModeToggle({ variant = 'info' }: { variant?: string }) {
  const { statMode, setStatMode } = useAppState()
  return (
    <div className="btn-group btn-group-sm flex-wrap" role="group" aria-label="İstatistik görünümü">
      {MODES.map((m) => (
        <button key={m.id} className={`btn btn-outline-${variant} ${statMode === m.id ? 'active' : ''}`} onClick={() => setStatMode(m.id)}>
          {m.label}
        </button>
      ))}
    </div>
  )
}

/** Kategori eşik filtresi: kategori + en düşük Z seçilip eklenir; oyuncu tüm koşulları sağlamalı. */
export function CatThresholdFilters({ filters, onChange }: { filters: CatFilters; onChange: (f: CatFilters) => void }) {
  const { cats, statMode } = useAppState()
  const active = activeCatFilters(filters, cats)
  const free = cats.filter((c) => typeof filters[c] !== 'number')
  const [cat, setCat] = useState<Cat | ''>('')
  const [min, setMin] = useState(1)
  const chosen = cat && free.includes(cat) ? cat : free[0]
  return (
    <div className="d-flex flex-wrap align-items-center gap-1">
      <strong className="me-1 text-info" title="Seçilen kategorilerde Z-skoru eşiğin altında kalan oyuncular gizlenir">
        Kategori Eşiği:
      </strong>
      {active.map(([c, m]) => (
        <span key={c} className="badge text-bg-info d-inline-flex align-items-center gap-1">
          {CAT_LABEL[c]} Z ≥ {m}
          <button type="button" className="btn-close btn-close-white" style={{ fontSize: '0.55em' }} aria-label={`${CAT_LABEL[c]} eşiğini kaldır`}
            onClick={() => onChange(setCatFilter(filters, c, null))} />
        </span>
      ))}
      {chosen && (
        <>
          <select className="form-select form-select-sm bg-dark text-white w-auto" value={chosen} aria-label="Kategori"
            onChange={(e) => setCat(e.target.value as Cat)}>
            {free.map((c) => <option key={c} value={c}>{CAT_LABEL[c]}</option>)}
          </select>
          <select className="form-select form-select-sm bg-dark text-white w-auto" value={min} aria-label="En düşük Z"
            onChange={(e) => setMin(Number(e.target.value))}>
            {CAT_FILTER_STEPS.map((s) => <option key={s} value={s}>Z ≥ {s}</option>)}
          </select>
          <button type="button" className="btn btn-sm btn-outline-info" onClick={() => onChange(setCatFilter(filters, chosen, min))}>+ Ekle</button>
        </>
      )}
      {active.length > 0 && (
        <button type="button" className="btn btn-sm btn-link text-secondary" onClick={() => onChange({})}>Temizle</button>
      )}
      {active.length > 0 && statMode === 'l15' && <small className="text-secondary">(son 15 gün Z'si)</small>}
    </div>
  )
}
