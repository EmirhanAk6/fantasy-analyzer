import type { Player } from '../api/types'
import { movedPlayers, type SavedPlayer, type SavedTrade } from '../lib/savedTrades'
import { useStoredState } from '../lib/storage'

const names = (list: SavedPlayer[]) => list.map((p) => p.name).join(', ')

/** Takas Analizi: kaydedilen takaslar. Satıra basınca takas yeniden kurulur; fark güncel istatistiklerle. */
export function SavedTrades({ trades, activeKey, byId, diffOf, onOpen, onRemove, removed, onUndo }: {
  trades: SavedTrade[]; activeKey: string; byId: Map<number, Player>
  /** Güncel Z farkı (alınan − verilen) */
  diffOf: (t: SavedTrade) => number
  onOpen: (t: SavedTrade) => void; onRemove: (t: SavedTrade) => void
  removed: SavedTrade | null; onUndo: () => void
}) {
  const [open, setOpen] = useStoredState('fp.savedTradesOpen', true)
  if (!trades.length && !removed) return null
  return (
    <section className="fp-card fp-saved mb-3" aria-label="Kayıtlı takaslar">
      <button type="button" className="fp-saved-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>★ Kayıtlı takaslar ({trades.length})</span><span aria-hidden="true">{open ? '▾' : '▸'}</span>
      </button>
      {open && trades.length > 0 && (
        <ul className="fp-saved-list">
          {trades.map((t) => {
            const diff = diffOf(t)
            const moved = movedPlayers(t, byId)
            return (
              <li key={t.key} className={t.key === activeKey ? 'active' : ''}>
                <button type="button" className="fp-saved-open" onClick={() => onOpen(t)}>
                  <span className="fp-saved-who">
                    <span><span className="text-success">Al</span> <strong>{names(t.receive)}</strong></span>
                    <span><span className="text-danger">Ver</span> <strong>{names(t.give)}</strong></span>
                    <small className="text-secondary">{t.otherTeam || 'Karşı takım seçilmedi'}</small>
                    {moved.length > 0 && <small className="text-warning-emphasis">Kayıttan sonra takımı değişti: {moved.join(', ')}</small>}
                  </span>
                  <span className={`fw-semibold tabular text-nowrap ${Math.abs(diff) < 0.005 ? '' : diff > 0 ? 'text-success' : 'text-danger'}`}>
                    {diff >= 0.005 ? '+' : ''}{(Math.abs(diff) < 0.005 ? 0 : diff).toFixed(2)} Z
                  </span>
                </button>
                <button type="button" className="btn btn-sm fp-saved-del" title="Kaydı sil"
                  aria-label={`Kaydı sil: ${names(t.receive)} / ${names(t.give)}`} onClick={() => onRemove(t)}>✕</button>
              </li>
            )
          })}
        </ul>
      )}
      {removed && (
        <div className="px-3 py-2 small text-secondary border-top" role="status">
          Kayıt silindi: {names(removed.receive)} / {names(removed.give)}{' '}
          <button type="button" className="btn btn-link btn-sm p-0 align-baseline" onClick={onUndo}>Geri al</button>
        </div>
      )}
    </section>
  )
}
