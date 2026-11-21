import { useAppState } from '../state'
import { CAT_LABEL, CAT_TITLE, MODES } from '../lib/stats'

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
