import { useState } from 'react'

import type { League } from '../api/types'
import { useStoredState } from '../lib/storage'
import { useAppState } from '../state'

export type View = 'players' | 'matchups' | 'compare' | 'vote' | 'admin'
export const VIEW_HASH: Record<View, string> = {
  players: 'oyuncular', matchups: 'eslesmeler', compare: 'karsilastir', vote: 'oylama', admin: 'yonetim',
}
const VIEW_LABEL: Record<View, string> = {
  players: '📊 Oyuncular', matchups: '⚔️ Eşleşmeler', compare: '🔍 Karşılaştır', vote: '🗳️ Oylama', admin: '🔑 Yönetim',
}
export const BASE_VIEWS: View[] = ['players', 'matchups', 'compare']

export function NavBar({ view, views = BASE_VIEWS, leagues, isPublic = false, leagueName, onSelectLeague, showViews = true }: {
  view: View
  /** Menüde görünen sekmeler (oylama ve yönetim sadece oylama açık ligde) */
  views?: View[]
  leagues: League[]; isPublic?: boolean; leagueName: string
  /** Yayındaki site: lig adresten seçilir ('' = başlangıç sayfası) */
  onSelectLeague?: (id: string) => void
  /** Başlangıç / lig isteği ekranında sekmeler ve takas düğmesi gizli */
  showViews?: boolean
}) {
  const { tradeA, tradeB, setTradeOpen } = useAppState()
  const [open, setOpen] = useState(false)
  return (
    <nav className="navbar navbar-expand-lg navbar-dark bg-black border-bottom border-secondary sticky-top mb-4">
      <div className="container-fluid px-4">
        <a className="navbar-brand fw-bold" href={isPublic ? './' : '#oyuncular'}
          onClick={isPublic && onSelectLeague ? (e) => { e.preventDefault(); onSelectLeague('') } : undefined}>
          🏀 Fantazi Panel
        </a>
        <button className="navbar-toggler" type="button" aria-label="Menü" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="navbar-toggler-icon" />
        </button>
        <div className={`collapse navbar-collapse ${open ? 'show' : ''}`}>
          <ul className="navbar-nav me-auto">
            {showViews && views.map((v) => (
              <li className="nav-item" key={v}>
                <a className={`nav-link text-nowrap ${view === v ? 'active' : ''}`} aria-current={view === v ? 'page' : undefined}
                  href={`#${VIEW_HASH[v]}`} onClick={() => setOpen(false)}>
                  {VIEW_LABEL[v]}
                </a>
              </li>
            ))}
          </ul>
          <LeagueSelector leagues={leagues} isPublic={isPublic} onSelect={onSelectLeague} />
          {showViews && (
            <button className="btn btn-warning btn-sm text-nowrap" onClick={() => setTradeOpen(true)} title={leagueName}>
              ⚖️ Takas Analizi ({tradeA.length + tradeB.length})
            </button>
          )}
        </div>
      </div>
    </nav>
  )
}

/** Lig menüsü. Yayındaki sitede: öne çıkan ve son açılan ligler; "Başka lig" başlangıç sayfasına gider. */
function LeagueSelector({ leagues, isPublic, onSelect }: {
  leagues: League[]; isPublic: boolean; onSelect?: (id: string) => void
}) {
  const { leagueId, setLeagueId: setStateLeague } = useAppState()
  const setLeagueId = onSelect ?? setStateLeague
  const [custom, setCustom] = useStoredState<string[]>('fp.customLeagues', [])
  const [adding, setAdding] = useState(false)
  const [input, setInput] = useState('')
  const [error, setError] = useState('')

  const known = new Set(leagues.map((l) => l.id))
  const customIds = isPublic ? [] : custom.filter((id) => !known.has(id))
  if (!isPublic && leagueId && !known.has(leagueId) && !customIds.includes(leagueId)) customIds.unshift(leagueId)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const id = input.trim()
    if (!/^\d+$/.test(id)) {
      setError('Lig ID sadece rakamlardan oluşmalı')
      return
    }
    setCustom((list) => [id, ...list.filter((x) => x !== id)].slice(0, 10))
    setLeagueId(id)
    setAdding(false)
    setError('')
    setInput('')
  }

  return (
    <div className="d-flex flex-nowrap align-items-center gap-2 me-lg-3 my-2 my-lg-0">
      <span className="text-secondary small text-nowrap">🏟️ Lig</span>
      <select className="form-select form-select-sm bg-dark text-white" style={{ minWidth: 200, maxWidth: 280 }} aria-label="Lig seç"
        value={leagueId}
        onChange={(e) => {
          if (e.target.value === '__add__') {
            if (isPublic) setLeagueId('')  // başlangıç sayfasında ID girilir
            else setAdding(true)
          } else setLeagueId(e.target.value)
        }}>
        {!leagueId && <option value="">Lig seç…</option>}
        {isPublic && leagues.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        {!isPublic && leagues.length > 0 && (
          <optgroup label="Liglerim">
            {leagues.map((l) => (
              <option key={l.id} value={l.id}>{l.name}{l.my_team_name ? ` — ${l.my_team_name}` : ''}</option>
            ))}
          </optgroup>
        )}
        {customIds.length > 0 && (
          <optgroup label="ID ile açılanlar">
            {customIds.map((id) => <option key={id} value={id}>Lig {id}</option>)}
          </optgroup>
        )}
        <option value="__add__">{isPublic ? '➕ Başka lig (ID ile)…' : '➕ ID ile lig aç…'}</option>
      </select>
      {adding && (
        <form className="input-group input-group-sm" style={{ width: 200 }} onSubmit={submit}>
          <input className="form-control bg-dark text-white" placeholder="Lig ID (ör. 123456)" inputMode="numeric" autoFocus
            aria-label="Lig ID" value={input} onChange={(e) => setInput(e.target.value)} />
          <button className="btn btn-primary" type="submit">Aç</button>
        </form>
      )}
      {error && <small className="text-warning text-nowrap">{error}</small>}
    </div>
  )
}
