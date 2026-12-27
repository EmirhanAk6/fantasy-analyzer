import { useState } from 'react'

import type { League } from '../api/types'
import { useStoredState } from '../lib/storage'
import { useTheme } from '../lib/theme'
import { TRADE_HASH, useAppState } from '../state'

export type View = 'players' | 'matchups' | 'schedule' | 'games' | 'compare' | 'trade' | 'suggest' | 'pickup' | 'report' | 'vote' | 'admin'
export const VIEW_HASH: Record<View, string> = {
  players: 'oyuncular', matchups: 'eslesmeler', schedule: 'takvim', games: 'maclar', compare: 'karsilastir', trade: TRADE_HASH, suggest: 'takas-onerileri', pickup: 'serbest-oyuncu', report: 'takas-karnesi', vote: 'oylama', admin: 'yonetim',
}
export const BASE_VIEWS: View[] = ['players', 'matchups', 'schedule', 'games', 'compare', 'trade', 'suggest', 'report', 'pickup']

const ICONS: Record<View | 'theme' | 'settings' | 'menu' | 'collapse', string> = {
  players: 'M16 11a4 4 0 1 0-8 0M4 20a8 8 0 0 1 16 0',
  matchups: 'M4 5h16v14H4zM12 5v14',
  schedule: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  games: 'M3 6h18v12H3zM12 6v12M7 10v4M17 10v4',
  compare: 'M7 4v16M17 4v16M3 8h8M13 16h8',
  suggest: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z',
  pickup: 'M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M3 20a7 7 0 0 1 11-5.7M18 14v6M15 17h6',
  report: 'M6 3h9l4 4v14H6zM9 12h6M9 16h4',
  vote: 'M4 12l5 5L20 6',
  admin: 'M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z',
  trade: 'M7 7h13l-3-3M17 17H4l3 3',
  theme: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
  settings: 'M4 6h9M17 6h3M4 12h3M11 12h9M4 18h9M17 18h3M15 4v4M9 10v4M15 16v4',
  menu: 'M4 7h16M4 12h16M4 17h16',
  collapse: 'M3 4h18v16H3zM9 4v16',
}

export function Icon({ name, size = 18 }: { name: keyof typeof ICONS; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"
      strokeLinejoin="round" aria-hidden="true"><path d={ICONS[name]} /></svg>
  )
}

const VIEW_ICON: Record<View, keyof typeof ICONS> = { players: 'players', matchups: 'matchups', schedule: 'schedule', games: 'games', compare: 'compare', trade: 'trade', suggest: 'suggest', pickup: 'pickup', report: 'report', vote: 'vote', admin: 'admin' }
export const VIEW_TEXT: Record<View, string> = { players: 'Oyuncular', matchups: 'Eşleşmeler', schedule: 'Takvim', games: 'Maçlar', compare: 'Karşılaştır', trade: 'Takas Analizi', suggest: 'Takas Önerileri', pickup: 'Serbest Oyuncu', report: 'Takas Karnesi', vote: 'Oylama', admin: 'Yönetim' }

/** Kenar menüsü: masaüstünde solda, açılır kapanır (fp.sidebarOpen); telefonda üst çubuktaki ☰ ile açılan çekmece. */
export function NavBar({ view, views = BASE_VIEWS, leagues, isPublic = false, leagueName, onSelectLeague, showViews = true, badges = {} }: {
  view: View
  /** Menüde görünen sekmeler (oylama ve yönetim sadece oylama açık ligde) */
  views?: View[]
  leagues: League[]; isPublic?: boolean; leagueName: string
  /** Yayındaki site: lig adresten seçilir ('' = başlangıç sayfası) */
  onSelectLeague?: (id: string) => void
  /** Başlangıç / lig isteği ekranında sekmeler ve takas düğmesi gizli */
  showViews?: boolean
  /** Sekme yanında sayı (ör. oyunu bekleyen oylama) */
  badges?: Partial<Record<View, number>>
}) {
  const { tradeA, tradeB, setSettingsOpen } = useAppState()
  const [expanded, setExpanded] = useStoredState('fp.sidebarOpen', true)
  const [drawer, setDrawer] = useState(false)
  const [theme, setTheme] = useTheme()
  const close = () => setDrawer(false)
  const tradeCount = tradeA.length + tradeB.length
  const brand = (
    <a className="fp-brand text-reset text-decoration-none" href={isPublic ? './' : '#oyuncular'}
      onClick={isPublic && onSelectLeague ? (e) => { e.preventDefault(); close(); onSelectLeague('') } : undefined}>
      FANTAZİ<span>PANEL</span>
    </a>
  )
  return (
    <>
      <header className="fp-topbar">
        <button className="fp-icon-btn" aria-label="Menüyü aç" aria-expanded={drawer} onClick={() => setDrawer(true)}><Icon name="menu" /></button>
        {brand}
        {showViews && view !== 'trade' && (
          <a className="btn btn-accent btn-sm ms-auto text-nowrap" href={`#${TRADE_HASH}`} title={leagueName}>
            Takas ({tradeCount})
          </a>
        )}
      </header>
      {drawer && <div className="fp-backdrop d-lg-none" onClick={close} />}
      <aside className={`fp-sidebar ${expanded ? '' : 'collapsed'} ${drawer ? 'drawer-open' : ''}`} aria-label="Ana menü">
        <div className="d-flex align-items-center justify-content-between gap-2 px-1 pb-3">
          <span className="fp-label">{brand}</span>
          <button className="fp-icon-btn fp-collapse-btn" aria-label={expanded ? 'Menüyü daralt' : 'Menüyü genişlet'}
            title={expanded ? 'Menüyü daralt' : 'Menüyü genişlet'} onClick={() => setExpanded(!expanded)}><Icon name="collapse" size={16} /></button>
          <button className="fp-icon-btn d-lg-none" aria-label="Menüyü kapat" onClick={close}>✕</button>
        </div>
        <div className="fp-label mb-2">
          <LeagueSelector leagues={leagues} isPublic={isPublic} onSelect={onSelectLeague ? (id) => { close(); onSelectLeague(id) } : undefined} />
        </div>
        {showViews && views.map((v) => (
          <a key={v} className={`fp-nav-item ${view === v ? 'active' : ''}`} aria-current={view === v ? 'page' : undefined}
            href={`#${VIEW_HASH[v]}`} title={VIEW_TEXT[v]} onClick={close}>
            <Icon name={VIEW_ICON[v]} />
            <span className="fp-label flex-grow-1">{VIEW_TEXT[v]}</span>
            {v === 'trade' && tradeCount > 0 && <span className="badge rounded-pill text-bg-secondary" title="Takastaki oyuncu">{tradeCount}</span>}
            {!!badges[v] && <span className="badge rounded-pill" style={{ background: 'var(--fp-accent)', color: 'var(--fp-on-accent)' }}>{badges[v]}</span>}
          </a>
        ))}
        {showViews && (
          <button className="fp-nav-item mt-auto" title="Ayarlar" onClick={() => { close(); setSettingsOpen(true) }}>
            <Icon name="settings" />
            <span className="fp-label">Ayarlar</span>
          </button>
        )}
        <button className={`fp-nav-item ${showViews ? '' : 'mt-auto'}`} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          title={theme === 'dark' ? 'Açık temaya geç' : 'Koyu temaya geç'}>
          <Icon name="theme" />
          <span className="fp-label">{theme === 'dark' ? 'Açık tema' : 'Koyu tema'}</span>
        </button>
      </aside>
    </>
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
    <div className="d-flex flex-column gap-1">
      <span className="text-secondary small px-1">Lig</span>
      <select className="form-select form-select-sm" aria-label="Lig seç"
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
        <form className="input-group input-group-sm" onSubmit={submit}>
          <input className="form-control" placeholder="Lig ID (ör. 123456)" inputMode="numeric" autoFocus
            aria-label="Lig ID" value={input} onChange={(e) => setInput(e.target.value)} />
          <button className="btn btn-accent" type="submit">Aç</button>
        </form>
      )}
      {error && <small className="text-danger">{error}</small>}
    </div>
  )
}
