import { Fragment, useMemo, useState } from 'react'

import { ApiError } from '../api/client'
import { usePlayerGames } from '../api/hooks'
import type { Cat, Player } from '../api/types'
import { seasonAverages } from '../lib/games'
import { activeConditions, passesCatFilters, type CatCondition } from '../lib/catFilters'
import { useStoredState } from '../lib/storage'
import {
  CAT_LABEL, CAT_TITLE, catVal, currentZ, fmtCat, fmtVal, FREE_AGENT, isOut, isPct, isPerGame, RATIO, showInclusionToggle, statVal, zOf, type StatMode,
} from '../lib/stats'
import { useAppState } from '../state'
import { ExpectedBadge, InjuryBadge, TrendBadge, ZBadge, ZText } from './Badges'
import { GameLogTable } from './GameLog'
import { InclusionToggle } from './Inclusion'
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
    default: return catVal(r.p, key, mode)
  }
}

export function PlayersTable({ players, teamFilter, injuryFilter, search, catFilters = [] }: {
  players: Player[]
  teamFilter: string
  injuryFilter: InjuryFilter
  search: string
  catFilters?: CatCondition[]
}) {
  const { statMode: mode, punts, cats, addToTrade, openPlayer, inclusion } = useAppState()
  const [sort, setSort] = useStoredState<{ key: SortKey; desc: boolean }>('fp.playersSort', { key: 'Z', desc: true })
  const [pageSize, setPageSize] = useStoredState('fp.pageSize', 25)
  const [page, setPage] = useState(0)

  const rows = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr')
    const thresholds = activeConditions(catFilters, cats)
    const filtered = players.filter((p) => {
      if (teamFilter === '__FA__' ? p.FANTASY_TEAM !== FREE_AGENT : teamFilter && p.FANTASY_TEAM !== teamFilter) return false
      if (injuryFilter === 'healthy' && p.INJ_STATUS) return false
      if (injuryFilter === 'noout' && isOut(p.INJ_STATUS)) return false
      if (injuryFilter === 'injured' && !p.INJ_STATUS) return false
      if (q && !p.PLAYER_NAME.toLocaleLowerCase('tr').includes(q)) return false
      if (!passesCatFilters(p, thresholds, mode)) return false
      return true
    })
    const out: Row[] = filtered.map((p) => ({ p, z: currentZ(p, punts, mode, cats) }))
    const dir = sort.desc ? -1 : 1
    // Kayıtlı sıralama başka ligin kategorisiyse (bu ligde sütun yok) değere göre sırala
    const key: SortKey = (CAT_LABEL as Record<string, string>)[sort.key] && !cats.includes(sort.key as Cat) ? 'Z' : sort.key
    out.sort((a, b) => {
      const va = sortValue(a, key, mode)
      const vb = sortValue(b, key, mode)
      if (typeof va === 'string' || typeof vb === 'string') return String(va).localeCompare(String(vb), 'tr') * dir
      return (va - vb) * dir
    })
    return out
  }, [players, teamFilter, injuryFilter, search, catFilters, punts, mode, sort, cats])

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

  // Ligin kategorileri (ör. 3P%, DD); yüzdelerde toplam/kalan sezon görünümünde isabet/deneme de yazılır
  const catCell = (p: Player, cat: Cat) => {
    const ratio = RATIO[cat]
    return (
      <>
        <ZText z={zOf(p, cat, mode)}>{fmtCat(catVal(p, cat, mode), cat, mode)}</ZText>
        {ratio && isPct(cat) && !isPerGame(mode) && (
          <><br /><small className="text-secondary">{fmtVal(statVal(p, ratio[0], mode), mode)}/{fmtVal(statVal(p, ratio[1], mode), mode)}</small></>
        )}
      </>
    )
  }

  // Satırın altında açılan son maçlar (aynı anda birden fazla açılabilir)
  const [openGames, setOpenGames] = useState<Record<number, boolean>>({})
  const toggleGames = (id: number) => setOpenGames((o) => ({ ...o, [id]: !o[id] }))

  return (
    <>
      <div className="table-responsive">
        <table className="table table-striped table-hover align-middle w-100">
          <thead>
            <tr>
              <th>Takas</th>
              <Th k="NAME">Oyuncu</Th>
              <Th k="Z" title="Punt hariç toplam Z-skor">Değer (Z)</Th>
              <Th k="TEAM">Takım</Th>
              <Th k="POS">Pozisyon</Th>
              <Th k="GP">GP</Th>
              <Th k="MIN">MIN</Th>
              {cats.map((c) => <Th key={c} k={c} title={CAT_TITLE[c]}>{CAT_LABEL[c]}</Th>)}
              <Th k="OWNER">Sahibi</Th>
            </tr>
          </thead>
          <tbody>
            {visible.map(({ p, z }) => (
              <Fragment key={p.PLAYER_ID}>
              <tr className={openGames[p.PLAYER_ID] ? 'fp-row-open' : ''}>
                <td className="text-nowrap">
                  <button className="btn btn-sm btn-outline-success py-0 px-2 me-1" title="Takım A'ya (aldıkların) ekle" onClick={() => addToTrade('A', p.PLAYER_ID)}>A</button>
                  <button className="btn btn-sm btn-outline-danger py-0 px-2" title="Takım B'ye (verdiklerin) ekle" onClick={() => addToTrade('B', p.PLAYER_ID)}>B</button>
                </td>
                <td className="text-nowrap">
                  <button className={`fp-games-btn ${openGames[p.PLAYER_ID] ? 'active' : ''}`} aria-expanded={!!openGames[p.PLAYER_ID]}
                    title="Son maçları göster" onClick={() => toggleGames(p.PLAYER_ID)}>{openGames[p.PLAYER_ID] ? '▾' : '▸'}</button>
                  <PlayerPhoto id={p.PLAYER_ID} name={p.PLAYER_NAME} />
                  <button className="btn btn-link p-0 text-body fw-bold text-decoration-none" title="Geçmişi göster" onClick={() => openPlayer(p.PLAYER_ID)}>
                    {p.PLAYER_NAME}
                  </button>
                  <TrendBadge player={p} punts={punts} cats={cats} />
                  <ExpectedBadge player={p} />
                  <InjuryBadge player={p} />
                  {showInclusionToggle(p, inclusion) && <InclusionToggle player={p} />}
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
                {cats.map((c) => <td key={c}>{catCell(p, c)}</td>)}
                <td>{p.FANTASY_TEAM === FREE_AGENT ? <span className="badge bg-success">Free Agent</span> : <small>{p.FANTASY_TEAM}</small>}</td>
              </tr>
              {openGames[p.PLAYER_ID] && (
                <tr className="fp-games-row">
                  <td colSpan={9 + cats.length}><PlayerGames player={p} cats={cats} /></td>
                </tr>
              )}
              </Fragment>
            ))}
            {!visible.length && <tr><td colSpan={9 + cats.length} className="text-center text-secondary">Oyuncu bulunamadı.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
        <div className="d-flex align-items-center gap-2 small text-secondary">
          <select className="form-select form-select-sm w-auto" value={pageSize}
            onChange={(e) => { setPageSize(Number(e.target.value)); setPage(0) }} aria-label="Sayfa başına">
            {PAGE_SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          {rows.length ? `${current * pageSize + 1}–${Math.min((current + 1) * pageSize, rows.length)} / ${rows.length} oyuncu` : '0 oyuncu'}
        </div>
        <div className="btn-group btn-group-sm">
          <button className="btn btn-outline-secondary" disabled={current === 0} onClick={() => setPage(current - 1)}>‹ Önceki</button>
          <span className="btn btn-outline-secondary disabled">{current + 1} / {pages}</span>
          <button className="btn btn-outline-secondary" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Sonraki ›</button>
        </div>
      </div>
    </>
  )
}

/** Oyuncu tablosunda satırın altında açılan son maçlar. */
function PlayerGames({ player, cats }: { player: Player; cats: Cat[] }) {
  const { leagueId } = useAppState()
  const q = usePlayerGames(player.PLAYER_ID, leagueId)
  const error = q.error ? (q.error instanceof ApiError && q.error.status === 503 ? 'Maç kayıtları henüz yayınlanmadı.' : q.error.message) : null
  return (
    <div className="py-2 px-1 fp-games-inner">
      <GameLogTable games={q.data?.items} cats={cats} avg={seasonAverages(player, cats)} loading={q.isLoading} error={error}
        title={`${player.PLAYER_NAME} · son maçlar`} />
    </div>
  )
}
