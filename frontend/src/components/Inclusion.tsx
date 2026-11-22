// Takım ortalamasına katılma seçimleri: genel anahtar ve oyuncu bazında düğme.
import type { Player } from '../api/types'
import { countsForTeam, LONG_INJURY_GAMES, overrideOf } from '../lib/stats'
import { useAppState } from '../state'

/** Genel anahtar: uzun süreli sakatlar da takım ortalamasına katılsın + elle seçimleri sıfırla. */
export function InclusionSwitch({ id }: { id: string }) {
  const { inclusion, setIncludeInjured, resetInclusion } = useAppState()
  const manual = Object.keys(inclusion.overrides).length
  return (
    <div className="d-flex flex-wrap align-items-center gap-2 small">
      <div className="form-check form-switch mb-0">
        <input className="form-check-input" type="checkbox" role="switch" id={id}
          checked={inclusion.includeInjured} onChange={(e) => setIncludeInjured(e.target.checked)} />
        <label className="form-check-label" htmlFor={id}
          title={`Kapalıyken ${LONG_INJURY_GAMES} maçtan fazla kaçıracak sakatlar takımın ortalamasına ve Z'sine katılmaz`}>
          Uzun süreli sakatları da ortalamaya kat
        </label>
      </div>
      {manual > 0 && (
        <span className="text-secondary">
          · {manual} oyuncuda elle seçim
          <button type="button" className="btn btn-link btn-sm p-0 ms-1 align-baseline" onClick={resetInclusion}>sıfırla</button>
        </span>
      )}
    </div>
  )
}

/** Oyuncu bazında katılır/katılmaz düğmesi (sadece bir fantazi takımdaki oyuncular için anlamlı). */
export function InclusionToggle({ player }: { player: Player }) {
  const { inclusion, togglePlayerInclusion } = useAppState()
  const counted = countsForTeam(player, inclusion)
  const manual = overrideOf(player, inclusion) !== undefined
  const title = [
    counted ? 'Takım ortalamasına katılıyor' : 'Takım ortalamasına katılmıyor',
    manual ? '(elle seçildi)' : '(kurala göre)',
    '– değiştirmek için tıkla',
  ].join(' ')
  return (
    <button type="button" title={title} aria-pressed={counted}
      className={`btn btn-sm py-0 px-1 ms-1 ${counted ? 'btn-outline-success' : 'btn-outline-secondary'}`}
      style={{ fontSize: '.7rem', lineHeight: 1.4 }}
      onClick={(e) => { e.stopPropagation(); togglePlayerInclusion(player) }}>
      {counted ? 'Σ ✓' : 'Σ ✗'}{manual ? '*' : ''}
    </button>
  )
}
