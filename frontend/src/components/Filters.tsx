import { useState } from 'react'

import type { Cat } from '../api/types'
import {
  activeConditions, addCondition, conditionLabel, defaultOp, removeCondition, type CatCondition, type CatOp,
} from '../lib/catFilters'
import { CAT_LABEL, CAT_TITLE, isPct, MODES } from '../lib/stats'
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

/** Kategori eşik filtresi: kategori + yön (en az / en fazla) + maç başı ortalama; oyuncu tüm koşulları sağlamalı. */
export function CatThresholdFilters({ conditions, onChange }: { conditions: CatCondition[]; onChange: (c: CatCondition[]) => void }) {
  const { cats, statMode } = useAppState()
  const active = activeConditions(conditions, cats)
  const [cat, setCat] = useState<Cat | ''>('')
  const [op, setOp] = useState<CatOp | ''>('')
  const [value, setValue] = useState('')
  const chosen = cat && cats.includes(cat) ? cat : cats[0]
  const chosenOp = op || (chosen ? defaultOp(chosen) : '>=')
  const add = () => {
    const n = Number(value.replace(',', '.'))
    if (!chosen || value.trim() === '' || !Number.isFinite(n)) return
    onChange(addCondition(conditions, { cat: chosen, op: chosenOp, value: n }))
    setValue('')
  }
  return (
    <div className="d-flex flex-wrap align-items-center gap-1">
      <strong className="me-1 text-info" title="Seçilen kategorilerde maç başı ortalaması koşulu sağlamayan oyuncular gizlenir">
        Kategori Eşiği:
      </strong>
      {active.map((c) => (
        <span key={`${c.cat}${c.op}`} className="badge text-bg-info d-inline-flex align-items-center gap-1">
          {conditionLabel(CAT_LABEL[c.cat], c)}
          <button type="button" className="btn-close" style={{ fontSize: '0.55em' }} aria-label={`${CAT_LABEL[c.cat]} koşulunu kaldır`}
            onClick={() => onChange(removeCondition(conditions, c))} />
        </span>
      ))}
      {chosen && (
        <form className="d-inline-flex align-items-center gap-1" onSubmit={(e) => { e.preventDefault(); add() }}>
          <select className="form-select form-select-sm bg-dark text-white w-auto" value={chosen} aria-label="Kategori"
            onChange={(e) => { setCat(e.target.value as Cat); setOp('') }}>
            {cats.map((c) => <option key={c} value={c}>{CAT_LABEL[c]}</option>)}
          </select>
          <select className="form-select form-select-sm bg-dark text-white w-auto" value={chosenOp} aria-label="Yön"
            onChange={(e) => setOp(e.target.value as CatOp)}>
            <option value=">=">≥ en az</option>
            <option value="<=">≤ en fazla</option>
          </select>
          <input type="text" inputMode="decimal" className="form-control form-control-sm bg-dark text-white" style={{ width: '5.5rem' }}
            placeholder={isPct(chosen) ? 'ör. 48' : 'ör. 1.5'} value={value} onChange={(e) => setValue(e.target.value)}
            aria-label="Maç başı eşik" />
          <button type="submit" className="btn btn-sm btn-outline-info" disabled={value.trim() === ''}>+ Ekle</button>
        </form>
      )}
      {active.length > 0 && (
        <button type="button" className="btn btn-sm btn-link text-secondary" onClick={() => onChange([])}>Temizle</button>
      )}
      <small className="text-secondary">({statMode === 'l15' ? 'son 15 gün ortalaması' : 'maç başı ortalama'})</small>
    </div>
  )
}
