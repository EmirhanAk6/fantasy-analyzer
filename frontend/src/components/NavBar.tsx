import { useState } from 'react'

import type { League } from '../api/types'
import { useStoredState } from '../lib/storage'
import { useAppState } from '../state'

export type View = 'players' | 'matchups' | 'compare'
export const VIEW_HASH: Record<View, string> = { players: 'oyuncular', matchups: 'eslesmeler', compare: 'karsilastir' }
const VIEW_LABEL: Record<View, string> = { players: '📊 Oyuncular', matchups: '⚔️ Eşleşmeler', compare: '🔍 Karşılaştır' }

export function NavBar({ view, leagues, isPublic = false, leagueName }: {
  view: View; leagues: League[]; isPublic?: boolean; leagueName: string
}) {
  const { tradeA, tradeB, setTradeOpen } = useAppState()
  const [open, setOpen] = useState(false)
  return (
    <nav className="navbar navbar-expand-lg navbar-dark bg-black border-bottom border-secondary sticky-top mb-4">
      <div className="container-fluid px-4">
        <a className="navbar-brand fw-bold" href="#oyuncular">🏀 Fantazi Panel</a>
        <button className="navbar-toggler" type="button" aria-label="Menü" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="navbar-toggler-icon" />
        </button>
        <div className={`collapse navbar-collapse ${open ? 'show' : ''}`}>
          <ul className="navbar-nav me-auto">
            {(Object.keys(VIEW_HASH) as View[]).map((v) => (
              <li className="nav-item" key={v}>
                <a className={`nav-link text-nowrap ${view === v ? 'active' : ''}`} aria-current={view === v ? 'page' : undefined}
                  href={`#${VIEW_HASH[v]}`} onClick={() => setOpen(false)}>
                  {VIEW_LABEL[v]}
                </a>
              </li>
            ))}
          </ul>
          {isPublic && leagues.length <= 1
            ? <span className="text-secondary small text-nowrap me-lg-3 my-2 my-lg-0">🏟️ {leagueName}</span>
            : <LeagueSelector leagues={leagues} isPublic={isPublic} />}
          <button className="btn btn-warning btn-sm text-nowrap" onClick={() => setTradeOpen(true)}>
            ⚖️ Takas Analizi ({tradeA.length + tradeB.length})
          </button>
        </div>
      </div>
    </nav>
  )
}

/** Lig menüsü. Yayındaki sitede sadece yayına gönderilmiş ligler var; ID ile lig açılamaz. */
function LeagueSelector({ leagues, isPublic }: { leagues: League[]; isPublic: boolean }) {
  const { leagueId, setLeagueId } = useAppState()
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
          if (e.target.value === '__add__') setAdding(true)
          else setLeagueId(e.target.value)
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
        {!isPublic && <option value="__add__">➕ ID ile lig aç…</option>}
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
