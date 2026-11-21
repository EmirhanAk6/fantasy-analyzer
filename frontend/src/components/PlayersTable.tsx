import { useMemo, useState } from 'react'

import type { Cat, Player } from '../api/types'
import { useStoredState } from '../lib/storage'
import {
  CAT_LABEL, COUNTING_CATS, currentZ, fmtVal, FREE_AGENT, isOut, isPerGame, pctOf, statVal, zOf, type StatMode,
} from '../lib/stats'
import { useAppState } from '../state'
import { InjuryBadge, TrendBadge, ZBadge, ZText } from './Badges'
import { PlayerPhoto } from './PlayerPhoto'

export type InjuryFilter = '' | 'healthy' | 'noout' | 'injured'
export { FREE_AGENT } from '../lib/stats'

type SortKey = 'Z' | 'NAME' | 'TEAM' | 'GP' | 'MIN' | Cat | 'OWNER' | 'POS'
const PAGE_SIZES = [25, 50, 100]

interface Row {
  p: Player
  z: number
}

function sortValue(r: Row, key: SortKey, mode: StatMode): number | string {
  switch (key) {
    case 'Z': return r.z
    case 'NAME': return r.p.PLAYER_NAME
    case 'TEAM': return r.p.TEAM_ABBREVIATION ?? ''
    case 'POS': return r.p.POSITION ?? ''
    case 'OWNER': return r.p.FANTASY_TEAM
    case 'GP': return mode === 'ros' ? r.p.GP_ROS : mode === 'l15' ? r.p.GP_L15 : r.p.GP
    case 'MIN': return statVal(r.p, 'MIN', mode)
    case 'FG_PCT':
    case 'FT_PCT': return pctOf(r.p, key, mode)
    default: return statVal(r.p, key, mode)
  }
}

export function PlayersTable({ players, teamFilter, injuryFilter, search }: {
  players: Player[]
  teamFilter: string
  injuryFilter: InjuryFilter
  search: string
}) {
  const { statMode: mode, punts, addToTrade, openPlayer } = useAppState()
  const [sort, setSort] = useStoredState<{ key: SortKey; desc: boolean }>('fp.playersSort', { key: 'Z', desc: true })
  const [pageSize, setPageSize] = useStoredState('fp.pageSize', 25)
  const [page, setPage] = useState(0)

  const rows = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr')
    const filtered = players.filter((p) => {
      if (teamFilter === '__FA__' ? p.FANTASY_TEAM !== FREE_AGENT : teamFilter && p.FANTASY_TEAM !== teamFilter) return false
      if (injuryFilter === 'healthy' && p.INJ_STATUS) return false
      if (injuryFilter === 'noout' && isOut(p.INJ_STATUS)) return false
      if (injuryFilter === 'injured' && !p.INJ_STATUS) return false
      if (q && !p.PLAYER_NAME.toLocaleLowerCase('tr').includes(q)) return false
      return true
    })
    const out: Row[] = filtered.map((p) => ({ p, z: currentZ(p, punts, mode) }))
    const dir = sort.desc ? -1 : 1
    out.sort((a, b) => {
      const va = sortValue(a, sort.key, mode)
      const vb = sortValue(b, sort.key, mode)
      if (typeof va === 'string' || typeof vb === 'string') return String(va).localeCompare(String(vb), 'tr') * dir
      return (va - vb) * dir
    })
    return out
  }, [players, teamFilter, injuryFilter, search, punts, mode, sort])

  const pages = Math.max(1, Math.ceil(rows.length / pageSize))
  const current = Math.min(page, pages - 1)
  const visible = rows.slice(current * pageSize, (current + 1) * pageSize)

  const Th = ({ k, children, title }: { k: SortKey; children: React.ReactNode; title?: string }) => (
    <th role="button" className="text-nowrap user-select-none" title={title}
      onClick={() => { setSort((s) => ({ key: k, desc: s.key === k ? !s.desc : k !== 'NAME' && k !== 'TEAM' && k !== 'OWNER' })); setPage(0) }}>
      {children}
      {sort.key === k && <span className="ms-1">{sort.desc ? '▾' : '▴'}</span>}
    </th>
  )

  const pctCell = (p: Player, cat: 'FG_PCT' | 'FT_PCT', made: string, att: string) => (
    <>
      <ZText z={zOf(p, cat, mode)}>{(pctOf(p, cat, mode) * 100).toFixed(1)}%</ZText>
      {!isPerGame(mode) && (
        <><br /><small className="text-secondary">{fmtVal(statVal(p, made, mode), mode)}/{fmtVal(statVal(p, att, mode), mode)}</small></>
      )}
    </>
  )

  return (
    <>
      <div className="table-responsive">
        <table className="table table-dark table-striped table-hover align-middle w-100">
          <thead>
            <tr>
              <th>Takas</th>
              <Th k="NAME">Oyuncu</Th>
              <Th k="Z" title="Punt hariç toplam Z-skor">Değer (Z)</Th>
              <Th k="TEAM">Takım</Th>
              <Th k="POS">Pozisyon</Th>
              <Th k="GP">GP</Th>
              <Th k="MIN">MIN</Th>
              {COUNTING_CATS.filter((c) => c !== 'TOV').map((c) => <Th key={c} k={c}>{CAT_LABEL[c]}</Th>)}
              <Th k="FG_PCT">FG%</Th>
              <Th k="FT_PCT">FT%</Th>
              <Th k="TOV">TOV</Th>
              <Th k="OWNER">Sahibi</Th>
            </tr>
          </thead>
          <tbody>
            {visible.map(({ p, z }) => (
              <tr key={p.PLAYER_ID}>
                <td className="text-nowrap">
                  <button className="btn btn-sm btn-outline-success py-0 px-2 me-1" title="Takım A'ya (aldıkların) ekle" onClick={() => addToTrade('A', p.PLAYER_ID)}>A</button>
                  <button className="btn btn-sm btn-outline-danger py-0 px-2" title="Takım B'ye (verdiklerin) ekle" onClick={() => addToTrade('B', p.PLAYER_ID)}>B</button>
                </td>
                <td className="text-nowrap">
                  <PlayerPhoto id={p.PLAYER_ID} name={p.PLAYER_NAME} />
                  <button className="btn btn-link p-0 text-white fw-bold text-decoration-none" title="Geçmişi göster" onClick={() => openPlayer(p.PLAYER_ID)}>
                    {p.PLAYER_NAME}
                  </button>
                  <TrendBadge player={p} punts={punts} />
                  <InjuryBadge player={p} />
                </td>
                <td><ZBadge z={z} /></td>
                <td>{p.TEAM_ABBREVIATION}</td>
                <td>{p.POSITION}</td>
                <td className="text-nowrap">
                  {mode === 'ros' ? (
                    <>
                      ~{p.GP_ROS} <small className="text-secondary">/ {p.GP_REMAINING}</small>
                      {!!p.GP_MISSED_INJ && <><br /><small className="text-danger" title="Sakatlık nedeniyle düşülen maç">🚑 −{p.GP_MISSED_INJ}</small></>}
                    </>
                  ) : mode === 'l15' ? p.GP_L15 : p.GP}
                </td>
                <td>{fmtVal(statVal(p, 'MIN', mode), mode)}</td>
                {COUNTING_CATS.filter((c) => c !== 'TOV').map((c) => (
                  <td key={c}><ZText z={zOf(p, c, mode)}>{fmtVal(statVal(p, c, mode), mode)}</ZText></td>
                ))}
                <td>{pctCell(p, 'FG_PCT', 'FGM', 'FGA')}</td>
                <td>{pctCell(p, 'FT_PCT', 'FTM', 'FTA')}</td>
                <td><ZText z={zOf(p, 'TOV', mode)}>{fmtVal(statVal(p, 'TOV', mode), mode)}</ZText></td>
                <td>{p.FANTASY_TEAM === FREE_AGENT ? <span className="badge bg-success">Free Agent</span> : <small>{p.FANTASY_TEAM}</small>}</td>
              </tr>
            ))}
            {!visible.length && <tr><td colSpan={18} className="text-center text-secondary">Oyuncu bulunamadı.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
        <div className="d-flex align-items-center gap-2 small text-secondary">
          <select className="form-select form-select-sm bg-dark text-white w-auto" value={pageSize}
            onChange={(e) => { setPageSize(Number(e.target.value)); setPage(0) }} aria-label="Sayfa başına">
            {PAGE_SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          {rows.length ? `${current * pageSize + 1}–${Math.min((current + 1) * pageSize, rows.length)} / ${rows.length} oyuncu` : '0 oyuncu'}
        </div>
        <div className="btn-group btn-group-sm">
          <button className="btn btn-outline-light" disabled={current === 0} onClick={() => setPage(current - 1)}>‹ Önceki</button>
          <span className="btn btn-outline-light disabled">{current + 1} / {pages}</span>
          <button className="btn btn-outline-light" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Sonraki ›</button>
        </div>
      </div>
    </>
  )
}
