import { useMemo, useState } from 'react'

import { useBoxDays } from '../api/hooks'
import type { BoxGame, Cat, Player } from '../api/types'
import { Alert } from '../components/Badges'
import { cell, WL } from '../components/GameLog'
import { GameStrip } from '../components/GameLine'
import { dayStrip, filterRows, gameRows, matchText, shiftStrip, sortRows, type BoxRow, type OwnerFilter } from '../lib/boxDays'
import { gameHeat } from '../lib/games'
import { dayDate, dayName } from '../lib/schedule'
import { CAT_LABEL, CAT_TITLE, fantasyTeams, lowerIsBetter } from '../lib/stats'
import { useStoredState } from '../lib/storage'
import { useAppState } from '../state'

type Mode = 'games' | 'day'
const MODES: { id: Mode; label: string }[] = [{ id: 'games', label: 'Maç maç' }, { id: 'day', label: 'Günün istatistikleri' }]
const FILTERS: { id: OwnerFilter; label: string }[] = [
  { id: 'all', label: 'Tümü' }, { id: 'mine', label: 'Kadrom' }, { id: 'league', label: 'Ligdekiler' }, { id: 'free', label: 'Serbest' },
]
const PAGE = 25

function Name({ row, mine }: { row: BoxRow; mine: string }) {
  const { openPlayer } = useAppState()
  return (
    <>
      {row.player
        ? <button type="button" className="fp-box-name" onClick={() => openPlayer(row.id)}>{row.name}</button>
        : <span className="fw-semibold">{row.name}</span>}
      <small className={`fp-box-owner ${row.owner && row.owner === mine ? 'mine' : ''}`}>{row.owner || 'Serbest'}</small>
    </>
  )
}

function StatCells({ row, cats }: { row: BoxRow; cats: Cat[] }) {
  return <>{cats.map((c) => <td key={c}><span className={gameHeat(c, row.log, row.avg[c])}>{cell(row.log, c)}</span></td>)}</>
}

/** Bir takımın kutu skoru: geniş ekranda tablo, telefonda ısı şeridi. */
function TeamBox({ team, score, won, rows, cats, mine, className = '' }: {
  team: string; score: number; won: boolean; rows: BoxRow[]; cats: Cat[]; mine: string; className?: string
}) {
  return (
    <section className={`card fp-card ${className}`}>
      <h2 className="fp-box-title">{team} <span className={won ? 'text-success' : 'text-secondary'}>{score}</span></h2>
      <div className="table-responsive d-none d-lg-block">
        <table className="table fp-box fp-box-fixed mb-0">
          <thead><tr><th scope="col" style={{ width: '30%' }}>Oyuncu</th><th scope="col">DK</th>{cats.map((c) => <th key={c} scope="col" title={CAT_TITLE[c]}>{CAT_LABEL[c]}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}><th scope="row"><Name row={r} mine={mine} /></th><td className="text-secondary">{Math.round(r.log.MIN ?? 0)}</td><StatCells row={r} cats={cats} /></tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="d-lg-none"><StripList rows={rows} cats={cats} mine={mine} /></div>
    </section>
  )
}

function StripList({ rows, cats, mine, withGame }: { rows: BoxRow[]; cats: Cat[]; mine: string; withGame?: boolean }) {
  return (
    <div className="fp-box-strips">
      {rows.map((r) => (
        <div key={r.id}>
          <div className="d-flex align-items-baseline gap-2 mb-1">
            <span><Name row={r} mine={mine} /></span>
            <small className="text-secondary text-nowrap ms-auto">{withGame && `${matchText(r.team, r.log)} · `}{Math.round(r.log.MIN ?? 0)} dk</small>
          </div>
          <GameStrip log={r.log} cats={cats} avg={r.avg} />
        </div>
      ))}
    </div>
  )
}

function GameByGame({ date, games, byId, cats, mine }: { date: string; games: BoxGame[]; byId: Map<number, Player>; cats: Cat[]; mine: string }) {
  const [index, setIndex] = useState(0)
  const [side, setSide] = useState<'away' | 'home'>('away')
  const all = useMemo(() => games.map((g) => gameRows(date, g, byId, cats)), [date, games, byId, cats])
  const i = Math.min(index, games.length - 1)
  const g = games[i]
  const homeWon = g.home_score > g.away_score
  const sides = [
    { id: 'away' as const, team: g.away, score: g.away_score, won: !homeWon },
    { id: 'home' as const, team: g.home, score: g.home_score, won: homeWon },
  ]
  return (
    <div className="fp-box-grid">
      <div className="fp-box-list">
        {games.map((x, n) => {
          const won = x.home_score > x.away_score
          const count = all[n].filter((r) => !!mine && r.owner === mine).length
          return (
            <button key={x.away + x.home} type="button" className={`fp-box-game ${n === i ? 'active' : ''}`} aria-pressed={n === i}
              onClick={() => { setIndex(n); setSide('away') }}>
              <span className={won ? 'lost' : ''}>{x.away}<b className="fp-display">{x.away_score}</b></span>
              <span className={won ? '' : 'lost'}>{x.home}<b className="fp-display">{x.home_score}</b></span>
              {count > 0 && <small>Kadrondan {count} oyuncu</small>}
            </button>
          )
        })}
      </div>
      <div className="fp-box-teams">
        <div className="fp-segment d-lg-none" role="group" aria-label="Takım">
          {sides.map((s) => <button key={s.id} type="button" className={side === s.id ? 'active' : ''} aria-pressed={side === s.id} onClick={() => setSide(s.id)}>{s.team} {s.score}</button>)}
        </div>
        {sides.map((s) => (
          <TeamBox key={s.id} team={s.team} score={s.score} won={s.won} cats={cats} mine={mine} rows={all[i].filter((r) => r.log.home === (s.id === 'home'))}
            className={side === s.id ? '' : 'd-none d-lg-flex'} />
        ))}
      </div>
    </div>
  )
}

function DayTable({ date, games, byId, cats, mine }: { date: string; games: BoxGame[]; byId: Map<number, Player>; cats: Cat[]; mine: string }) {
  const [filter, setFilter] = useStoredState<OwnerFilter>('fp.gamesFilter', 'all')
  const [sort, setSort] = useState<Cat>(cats[0])
  const [showAll, setShowAll] = useState(false)
  const cat = cats.includes(sort) ? sort : cats[0]
  const all = useMemo(() => games.flatMap((g) => gameRows(date, g, byId, cats)), [date, games, byId, cats])
  const rows = useMemo(() => sortRows(filterRows(all, filter, mine), cat), [all, filter, mine, cat])
  const shown = showAll ? rows : rows.slice(0, PAGE)
  const arrow = lowerIsBetter(cat) ? '↑' : '↓'
  return (
    <>
      <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
        <div className="fp-segment fp-cal-seg" role="group" aria-label="Oyuncular">
          {FILTERS.map((f) => <button key={f.id} type="button" className={filter === f.id ? 'active' : ''} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label}</button>)}
        </div>
        <select className="form-select w-auto d-lg-none" aria-label="Sırala" value={cat} onChange={(e) => setSort(e.target.value as Cat)}>
          {cats.map((c) => <option key={c} value={c}>Sırala: {CAT_LABEL[c]}</option>)}
        </select>
        <span className="small text-secondary ms-auto">{rows.length} oyuncu</span>
      </div>
      {rows.length === 0 ? <div className="text-secondary mb-3">Bu gün bu listeden oynayan yok.</div> : (
        <div className="card fp-card mb-3">
          <div className="table-responsive d-none d-lg-block">
            <table className="table fp-box fp-box-fixed mb-0">
              <thead>
                <tr>
                  <th scope="col" style={{ width: '24%' }}>Oyuncu</th><th scope="col" style={{ width: '14%' }}>Maç</th><th scope="col">DK</th>
                  {cats.map((c) => (
                    <th key={c} scope="col" aria-sort={c === cat ? (lowerIsBetter(c) ? 'ascending' : 'descending') : undefined}>
                      <button type="button" className={`fp-box-sort ${c === cat ? 'active' : ''}`} title={CAT_TITLE[c]} onClick={() => setSort(c)}>{CAT_LABEL[c]}{c === cat && ` ${arrow}`}</button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id}>
                    <th scope="row"><Name row={r} mine={mine} /></th>
                    <td className="text-secondary text-nowrap">{matchText(r.team, r.log)} <WL wl={r.log.wl} /></td>
                    <td className="text-secondary">{Math.round(r.log.MIN ?? 0)}</td>
                    <StatCells row={r} cats={cats} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="d-lg-none"><StripList rows={shown} cats={cats} mine={mine} withGame /></div>
        </div>
      )}
      {rows.length > PAGE && (
        <button type="button" className="btn btn-outline-secondary btn-sm mb-3" onClick={() => setShowAll(!showAll)}>
          {showAll ? `İlk ${PAGE} oyuncu` : `Hepsini göster (${rows.length})`}
        </button>
      )}
    </>
  )
}

/** Oynanan maçlar (#maclar): gün seçilir; maç maç kutu skorlar ya da o gün oynayan herkes tek tabloda. */
export function GamesView({ players, leagueId, myTeamName }: { players: Player[]; leagueId: string; myTeamName: string | null }) {
  const { cats } = useAppState()
  const [mode, setMode] = useStoredState<Mode>('fp.gamesMode', 'games')
  const [day, setDay] = useState('')
  const [end, setEnd] = useState('')
  // '' = son maç günü; gün değişirken önceki günün tablosu kalır (sayfa zıplamasın)
  const box = useBoxDays(day, day, true, true)
  // Takım seçimi takvim ve takas önerileriyle ortak
  const [saved, setSaved] = useStoredState<Record<string, string>>('fp.suggestTeam', {})
  const teams = useMemo(() => fantasyTeams(players), [players])
  const mine = teams.includes(saved[leagueId]) ? saved[leagueId] : myTeamName && teams.includes(myTeamName) ? myTeamName : ''
  const byId = useMemo(() => new Map(players.map((p) => [p.PLAYER_ID, p])), [players])

  if (box.error) {
    return <Alert kind="info">{box.error.message}</Alert>
  }
  if (!box.data) return <div className="text-secondary">Yükleniyor…</div>
  const { dates, days } = box.data
  const last = dates[dates.length - 1]
  if (!last) return <div className="text-secondary">Bu sezon biten maç yok.</div>
  const stripEnd = end || last
  const strip = dayStrip(stripEnd)
  const selected = day || last
  const current = days[0]
  const has = new Set(dates)

  return (
    <>
      <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
        <div className="fp-segment fp-cal-seg" role="group" aria-label="Görünüm">
          {MODES.map((m) => <button key={m.id} type="button" className={mode === m.id ? 'active' : ''} aria-pressed={mode === m.id} onClick={() => setMode(m.id)}>{m.label}</button>)}
        </div>
        {teams.length > 0 && (
          <select className="form-select w-auto" aria-label="Kadrom" value={mine} onChange={(e) => setSaved((s) => ({ ...s, [leagueId]: e.target.value }))}>
            {!mine && <option value="">Takımını seç</option>}
            {teams.map((t) => <option key={t}>{t}</option>)}
          </select>
        )}
        <div className="fp-days" role="group" aria-label="Gün">
          <button type="button" className="fp-day-nav" aria-label="Önceki 7 gün" disabled={strip[0] <= dates[0]} onClick={() => setEnd(shiftStrip(stripEnd, -1, last))}>‹</button>
          {strip.map((d) => (
            <button key={d} type="button" className={d === selected ? 'active' : ''} aria-pressed={d === selected} disabled={!has.has(d)} onClick={() => setDay(d)}>
              {dayName(d)}<small>{dayDate(d)}</small>
            </button>
          ))}
          <button type="button" className="fp-day-nav" aria-label="Sonraki 7 gün" disabled={stripEnd >= last} onClick={() => setEnd(shiftStrip(stripEnd, 1, last))}>›</button>
        </div>
      </div>
      <div style={{ opacity: box.isPlaceholderData ? 0.5 : 1 }}>
        {!current?.games.length ? <div className="text-secondary">Bu günün maç kaydı yok.</div>
          : mode === 'games' ? <GameByGame key={current.date} date={current.date} games={current.games} byId={byId} cats={cats} mine={mine} />
          : <DayTable date={current.date} games={current.games} byId={byId} cats={cats} mine={mine} />}
      </div>
      <p className="small text-secondary mt-3">Renk oyuncunun kendi ortalamasına göre: yeşil üstünde, kırmızı altında. Sadece biten maçlar, günler ABD saatine göre.</p>
    </>
  )
}
