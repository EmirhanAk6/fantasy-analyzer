import { useMemo, useState } from 'react'

import type { Player, PlayerList } from '../api/types'
import { Alert } from '../components/Badges'
import { ModeToggle, PuntFilters } from '../components/Filters'
import { LeagueTable } from '../components/LeagueTable'
import { FREE_AGENT, PlayersTable, type InjuryFilter } from '../components/PlayersTable'
import { MODE_HINTS } from '../lib/stats'
import { useAppState } from '../state'

export function PlayersView({ data, loading, error }: { data?: PlayerList; loading: boolean; error: Error | null }) {
  const { statMode, leagueId } = useAppState()
  const [teamFilter, setTeamFilter] = useState('')
  const [injuryFilter, setInjuryFilter] = useState<InjuryFilter>('')
  const [search, setSearch] = useState('')
  const players: Player[] = data?.items ?? []

  const teams = useMemo(
    () => [...new Set(players.map((p) => p.FANTASY_TEAM).filter((t) => t && t !== FREE_AGENT))].sort((a, b) => a.localeCompare(b, 'tr')),
    [players],
  )
  // Lig değişince takım filtresi geçersiz kalabilir
  const team = teamFilter === '__FA__' || teams.includes(teamFilter) ? teamFilter : ''

  return (
    <>
      <div className="row g-2 mb-3 align-items-center">
        <div className="col-lg-6"><PuntFilters /></div>
        <div className="col-lg-6 text-lg-end">
          <input className="form-control form-control-sm bg-dark text-white d-inline-block w-auto" placeholder="🔎 Oyuncu ara"
            value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Oyuncu ara" />
        </div>
      </div>
      <div className="row g-2 mb-3 align-items-center">
        <div className="col-lg-6 d-flex flex-wrap align-items-center gap-2">
          <strong>Görünüm:</strong>
          <ModeToggle />
        </div>
        <div className="col-lg-6 text-lg-end">
          <label htmlFor="teamFilter" className="me-2"><strong>Fantazi Takım:</strong></label>
          <select id="teamFilter" className="form-select form-select-sm d-inline-block w-auto bg-dark text-white" value={team}
            onChange={(e) => setTeamFilter(e.target.value)}>
            <option value="">Tüm Oyuncular</option>
            <option value="__FA__">Sadece Free Agent</option>
            {teams.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <select className="form-select form-select-sm d-inline-block w-auto bg-dark text-white ms-2" value={injuryFilter}
            onChange={(e) => setInjuryFilter(e.target.value as InjuryFilter)} aria-label="Sakatlık filtresi">
            <option value="">Sakatlık: Hepsi</option>
            <option value="healthy">Sadece sağlam</option>
            <option value="noout">"Out" olanları gizle</option>
            <option value="injured">Sadece sakatlar</option>
          </select>
        </div>
        {MODE_HINTS[statMode] && <div className="col-12"><small className="text-secondary">{MODE_HINTS[statMode]}</small></div>}
      </div>

      <LeagueTable />

      {error && <Alert kind="danger">Oyuncu verisi alınamadı: {error.message}</Alert>}
      {data?.rosters_error && leagueId && <Alert small>Kadrolar alınamadı, sahiplik bilgisi eksik: {data.rosters_error}</Alert>}
      {loading && !data ? (
        <div className="text-secondary">Oyuncular yükleniyor... (ilk açılışta NBA verisi çekildiği için biraz sürebilir)</div>
      ) : (
        <PlayersTable players={players} teamFilter={team} injuryFilter={injuryFilter} search={search} />
      )}
    </>
  )
}
