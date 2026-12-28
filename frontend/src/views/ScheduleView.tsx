import { Fragment, useEffect, useMemo, useRef, useState } from 'react'

import { useBoxDays, useSchedule } from '../api/hooks'
import type { GameLog, Player } from '../api/types'
import { Alert, InjuryBadge } from '../components/Badges'
import { GameLine } from '../components/GameLine'
import { PlayerPhoto } from '../components/PlayerPhoto'
import { playedOn } from '../lib/boxDays'
import { gameLabel } from '../lib/games'
import { byTeam, dayDate, dayName, todayEt, weekDays, weekPlan, type PlayerGame } from '../lib/schedule'
import { startingSlots } from '../lib/positions'
import { countsForTeam, fantasyTeams } from '../lib/stats'
import { useStoredState } from '../lib/storage'
import { useAppState } from '../state'

type Tab = 'team' | 'league' | 'nba'
const TABS: { id: Tab; label: string }[] = [{ id: 'team', label: 'Kadrom' }, { id: 'league', label: 'Lig' }, { id: 'nba', label: 'NBA takımları' }]

function GameCell({ g, bench, dnp }: { g?: PlayerGame; bench?: boolean; dnp?: boolean }) {
  if (!g) return <span className="fp-cal-off">·</span>
  if (dnp) return <span className="fp-cal-game done" title="takımı oynadı, kendisi çıkmadı">{g.home ? '' : '@'}{g.opp}<small>oynamadı</small></span>
  const cls = g.out ? 'out' : bench ? 'bench' : g.left === 0 ? 'done' : ''
  const note = g.out ? 'sakat, oynaması beklenmiyor' : bench ? 'maçı var ama başlangıç yeri yok' : g.left === 0 ? 'oynandı' : ''
  return (
    <span className={`fp-cal-game ${cls}`} title={[g.b2b ? 'back-to-back 2. gece' : '', note].filter(Boolean).join(' · ') || undefined}>
      {g.home ? '' : '@'}{g.opp}{g.b2b && <i aria-label="back-to-back">B2B</i>}
    </span>
  )
}

/** Oynanmış maç: sayı/ribaund/asist; basınca o maçın bütün istatistikleri satırın altında açılır. */
function PlayedCell({ log, open, onClick }: { log: GameLog; open: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`fp-cal-game fp-cal-played ${open ? 'open' : ''}`} aria-expanded={open} title="sayı / ribaund / asist" onClick={onClick}>
      {log.PTS ?? 0}/{log.REB ?? 0}/{log.AST ?? 0}
      <small>{gameLabel(log).opp} <b className={log.wl === 'W' ? 'text-success' : 'text-danger'}>{log.wl === 'W' ? 'G' : 'M'}</b></small>
    </button>
  )
}

/** Haftalık maç takvimi (#takvim): fantazi kadrosu gün gün, ligdeki takımların ve NBA takımlarının maç sayıları. */
export function ScheduleView({ players, loading, error, leagueId, myTeamName }: {
  players: Player[]; loading: boolean; error: Error | null; leagueId: string; myTeamName: string | null
}) {
  const { cats, rosterSlots, inclusion, openPlayer } = useAppState()
  const schedule = useSchedule()
  const [tab, setTab] = useState<Tab>('team')
  const [offset, setOffset] = useState(0)
  // Takım seçimi takas önerileriyle ortak: aynı kişi aynı takıma bakar
  const [saved, setSaved] = useStoredState<Record<string, string>>('fp.suggestTeam', {})
  const teams = useMemo(() => fantasyTeams(players), [players])
  const team = teams.includes(saved[leagueId]) ? saved[leagueId] : myTeamName && teams.includes(myTeamName) ? myTeamName : teams[0] ?? ''

  const now = useMemo(() => new Date(), [schedule.dataUpdatedAt, offset])
  const today = todayEt(now)
  const days = useMemo(() => weekDays(today, offset), [today, offset])
  const sched = useMemo(() => byTeam(schedule.data?.games ?? []), [schedule.data])
  // Oynanan günlerin kutu skorları; alınamazsa takvim eskisi gibi (sadece rakip) çalışır
  const boxScores = useBoxDays(days[0], today < days[6] ? today : days[6], tab === 'team' && days[0] <= today)
  const boxDays = useMemo(() => new Map((boxScores.data?.days ?? []).map((d) => [d.date, d])), [boxScores.data])
  const [openGame, setOpenGame] = useState<{ id: number; day: string } | null>(null)
  const slots = useMemo(() => startingSlots(rosterSlots), [rosterSlots])
  const plans = useMemo(
    () => teams.map((t) => ({ team: t, plan: weekPlan(players.filter((p) => p.FANTASY_TEAM === t), sched, days, slots, now, cats, undefined, rosterSlots?.active) }))
      .sort((a, b) => b.plan.usable - a.plan.usable || b.plan.total - a.plan.total),
    [teams, players, sched, days, slots, now, cats, rosterSlots],
  )
  const nba = useMemo(() => [...sched.entries()]
    .map(([abbr, list]) => ({ abbr, games: list.filter((g) => g.date >= days[0] && g.date <= days[6]) }))
    .sort((a, b) => b.games.length - a.games.length || a.abbr.localeCompare(b.abbr)), [sched, days])

  // Telefonda tablo yatay kayar: açılışta bugünün sütununa gelinir
  const box = useRef<HTMLDivElement>(null)
  const loaded = !!schedule.data && players.length > 0
  useEffect(() => {
    const el = box.current
    const cell = el?.querySelector<HTMLElement>('thead .today')
    const name = el?.querySelector<HTMLElement>('thead .fp-cal-name')
    if (el) el.scrollLeft = cell && name ? cell.offsetLeft - name.offsetWidth - 8 : 0
  }, [loaded, offset, tab])

  if (error && !players.length) return <Alert>{error.message}</Alert>
  if (schedule.error) return <Alert kind="info">{schedule.error.message}</Alert>
  if ((loading && !players.length) || schedule.isLoading) return <div className="text-secondary">Yükleniyor…</div>

  const plan = plans.find((x) => x.team === team)?.plan
  const roster = plan ? players.filter((p) => p.FANTASY_TEAM === team)
    .sort((a, b) => plan.games.get(b.PLAYER_ID)!.filter((g) => !g.out).length - plan.games.get(a.PLAYER_ID)!.filter((g) => !g.out).length || b.TOTAL_Z - a.TOTAL_Z) : []
  const head = (
    <tr>
      <th className="fp-cal-name" scope="col">{tab === 'team' ? 'Oyuncu' : 'Takım'}</th>
      <th scope="col">Maç</th>
      {days.map((d) => <th key={d} scope="col" className={d === today ? 'today' : ''}>{dayName(d)}<small>{dayDate(d)}</small></th>)}
    </tr>
  )

  return (
    <>
      <div className="d-flex flex-wrap gap-2 mb-3">
        <div className="fp-segment fp-cal-seg" role="group" aria-label="Hafta">
          {['Bu hafta', 'Gelecek hafta'].map((l, i) => (
            <button key={l} type="button" className={offset === i ? 'active' : ''} aria-pressed={offset === i} onClick={() => setOffset(i)}>{l}</button>
          ))}
        </div>
        <div className="fp-segment fp-cal-seg" role="group" aria-label="Görünüm">
          {TABS.map((t) => (
            <button key={t.id} type="button" className={tab === t.id ? 'active' : ''} aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>{t.label}</button>
          ))}
        </div>
        {tab === 'team' && teams.length > 0 && (
          <select className="form-select w-auto" aria-label="Takım" value={team} onChange={(e) => setSaved((s) => ({ ...s, [leagueId]: e.target.value }))}>
            {teams.map((t) => <option key={t}>{t}</option>)}
          </select>
        )}
      </div>

      {tab === 'team' && plan && (
        <div className="fp-cal-stats mb-3">
          <div><b className="fp-display">{plan.usable}</b>oynatabileceğin maç</div>
          <div><b className="fp-display">{plan.total - plan.usable}</b>yedekte kalan maç</div>
          <div><b className="fp-display">{plan.days.filter((d) => d.day >= today).reduce((s, d) => s + d.empty, 0)}</b>boş yer{offset === 0 && ' (kalan günler)'}</div>
        </div>
      )}

      <div className="card fp-card mb-3">
        <div className="table-responsive" ref={box}>
          <table className="table fp-cal mb-0">
            <thead>{head}</thead>
            {tab === 'team' && plan && (
              <tbody>
                <tr className="fp-cal-sum">
                  <th className="fp-cal-name" scope="row">Boş yer <small>({slots.length} yerden)</small></th><td />
                  {plan.days.map((d) => (
                    <td key={d.day} title={d.benched.length ? `Yedekte kalan: ${d.benched.map((p) => p.PLAYER_NAME).join(', ')}` : undefined}>
                      {d.benched.length > 0 ? <span className="text-danger">+{d.benched.length} fazla</span> : d.empty}
                    </td>
                  ))}
                </tr>
                {roster.map((p) => {
                  const games = plan.games.get(p.PLAYER_ID)!
                  const played = (day: string) => playedOn(boxDays.get(day), p.PLAYER_ID, String(p.TEAM_ABBREVIATION || ''))
                  const opened = openGame?.id === p.PLAYER_ID ? played(openGame.day) : undefined
                  return (
                    <Fragment key={p.PLAYER_ID}>
                    <tr className={countsForTeam(p, inclusion) ? '' : 'fp-cal-dim'}>
                      <th className="fp-cal-name" scope="row">
                        <button type="button" onClick={() => openPlayer(p.PLAYER_ID)}>
                          <PlayerPhoto id={p.PLAYER_ID} name={p.PLAYER_NAME} size={28} />
                          <span><span className="text-truncate d-block">{p.PLAYER_NAME}</span><small>{p.TEAM_ABBREVIATION} · {p.POSITION}<InjuryBadge player={p} /></small></span>
                        </button>
                      </th>
                      <td className="fw-bold">{games.filter((g) => !g.out).length}</td>
                      {plan.days.map((d) => (
                        <td key={d.day} className={d.day === today ? 'today' : ''}>
                          {(() => {
                            const log = played(d.day)
                            if (log && log !== 'dnp') {
                              const open = openGame?.id === p.PLAYER_ID && openGame.day === d.day
                              return <PlayedCell log={log} open={open} onClick={() => setOpenGame(open ? null : { id: p.PLAYER_ID, day: d.day })} />
                            }
                            return <GameCell g={games.find((g) => g.date === d.day)} bench={d.benched.includes(p)} dnp={log === 'dnp'} />
                          })()}
                        </td>
                      ))}
                    </tr>
                    {opened && opened !== 'dnp' && (
                      <tr className="fp-games-row"><td colSpan={days.length + 2}><GameLine player={p} log={opened} cats={cats} onClose={() => setOpenGame(null)} /></td></tr>
                    )}
                    </Fragment>
                  )
                })}
              </tbody>
            )}
            {tab === 'league' && (
              <tbody>
                {plans.map(({ team: t, plan: w }) => (
                  <tr key={t} className={t === team ? 'fp-cal-mine' : ''}>
                    <th className="fp-cal-name" scope="row">{t}</th>
                    <td><b>{w.usable}</b>{w.total > w.usable && <small className="text-secondary"> /{w.total}</small>}</td>
                    {w.days.map((d) => <td key={d.day} className={d.day === today ? 'today' : ''}>{d.starters.size || <span className="fp-cal-off">·</span>}</td>)}
                  </tr>
                ))}
              </tbody>
            )}
            {tab === 'nba' && (
              <tbody>
                {nba.map(({ abbr, games }) => (
                  <tr key={abbr}>
                    <th className="fp-cal-name" scope="row">{abbr}</th>
                    <td className={`fw-bold ${games.length >= 4 ? 'text-success' : games.length <= 2 ? 'text-danger' : ''}`}>{games.length}</td>
                    {days.map((d) => {
                      const g = games.find((x) => x.date === d)
                      return <td key={d} className={d === today ? 'today' : ''}><GameCell g={g && { ...g, left: d < today ? 0 : 1, out: false }} /></td>
                    })}
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        </div>
      </div>
      <p className="small text-secondary">
        Günler ABD saatine göre. {tab === 'league' ? 'Büyük sayı kadroya sığan maç, küçüğü toplam.' : tab === 'team' ? 'Oynanan maçta sayı/ribaund/asist yazar, basınca bütün istatistikler açılır. Üstü çizili sakat, kesik çerçeveli yedekte kalıyor.' : 'Soluk maç oynandı.'}
      </p>
    </>
  )
}
