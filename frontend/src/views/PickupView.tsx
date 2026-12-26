import { useEffect, useMemo, useState } from 'react'

import { useSchedule } from '../api/hooks'
import type { MatchupList, Player } from '../api/types'
import { Alert, InjuryBadge } from '../components/Badges'
import { PlayerPhoto } from '../components/PlayerPhoto'
import { weekData } from '../lib/matchups'
import { suggestPickups, type Pickup } from '../lib/pickups'
import { pctText } from '../lib/projection'
import { startingSlots } from '../lib/positions'
import { byTeam, todayEt, weekDays } from '../lib/schedule'
import { CAT_LABEL, fantasyTeams } from '../lib/stats'
import { useStoredState } from '../lib/storage'
import { PRIORITIES, priorityWeights, resolvePriorities, teamPunts, type Priorities } from '../lib/tradeSuggest'
import { useAppState } from '../state'

function Who({ p, label, out }: { p: Player; label: string; out?: boolean }) {
  const { openPlayer } = useAppState()
  return (
    <button type="button" className={`fp-pick-who ${out ? 'out' : ''}`} onClick={() => openPlayer(p.PLAYER_ID)}>
      <PlayerPhoto id={p.PLAYER_ID} name={p.PLAYER_NAME} size={36} />
      <span><small>{label}</small><strong>{p.PLAYER_NAME}</strong><small>{p.TEAM_ABBREVIATION} · {p.POSITION}<InjuryBadge player={p} /></small></span>
    </button>
  )
}

function PickupCard({ s, week }: { s: Pickup; week: boolean }) {
  const ups = s.cats.filter((c) => c.after > c.before).slice(0, 4), downs = s.cats.filter((c) => c.after < c.before).slice(0, 2)
  return (
    <div className="card fp-card fp-pick">
      <div className="fp-pick-pair">
        <Who p={s.add} label="Al" />
        {s.drop ? <Who p={s.drop} label="Bırak" out /> : <span className="fp-pick-room">Boş yere eklenir</span>}
      </div>
      <div className="fp-pick-facts">
        <span><b className="fp-display">{s.games > 0 ? `+${s.games}` : s.games}</b> maç</span>
        {week && <span>Kazanma ihtimali <b>{pctText(s.winBefore)} → {pctText(s.winAfter)}</b></span>}
        {s.longTerm !== null && Math.abs(s.longTerm) >= 0.5 && (
          <span className={s.longTerm < 0 ? 'text-danger' : 'text-success'}>Kalan sezonda {s.longTerm > 0 ? 'daha değerli' : 'daha az değerli'} ({s.longTerm > 0 ? '+' : ''}{s.longTerm.toFixed(1)} Z)</span>
        )}
      </div>
      <div className="d-flex flex-wrap gap-2">
        {[...ups, ...downs].map((c) => (
          <span key={c.cat} className={`fp-pick-cat ${c.after > c.before ? 'fp-heat-p1' : 'fp-heat-n1'}`}>
            <b>{CAT_LABEL[c.cat]}</b> {pctText(c.before)} → {pctText(c.after)}
          </span>
        ))}
      </div>
    </div>
  )
}

/** Serbest oyuncu önerileri (#serbest-oyuncu). Takım, öncelik ve dokunulmazlar Takas Önerileri ile ortak. */
export function PickupView({ players, loading, error, matchups, leagueId, myTeamName }: {
  players: Player[]; loading: boolean; error: Error | null; matchups?: MatchupList; leagueId: string; myTeamName: string | null
}) {
  const { cats, inclusion, rosterLimit, rosterSlots } = useAppState()
  const schedule = useSchedule()
  const teams = useMemo(() => fantasyTeams(players), [players])
  const [savedTeam, setSavedTeam] = useStoredState<Record<string, string>>('fp.suggestTeam', {})
  const [priorities, setPriorities] = useStoredState<Record<string, Priorities>>('fp.suggestPriority', {})
  const [untouchables] = useStoredState<Record<string, number[]>>('fp.untouchable', {})
  const [offset, setOffset] = useState(0)
  const [result, setResult] = useState<Pickup[] | null>(null)

  const team = teams.includes(savedTeam[leagueId]) ? savedTeam[leagueId] : myTeamName && teams.includes(myTeamName) ? myTeamName : teams[0] ?? ''
  const wKey = `${leagueId}|${team}`
  const auto = useMemo(() => teamPunts(players, team, cats, inclusion), [players, team, cats, inclusion])
  const resolved = useMemo(() => resolvePriorities(cats, auto, priorities[wKey]), [cats, auto, priorities, wKey])
  const untouchable = untouchables[leagueId]
  const week = useMemo(() => weekData(matchups?.items ?? []), [matchups])
  const me = week.teams.find((t) => t.name === team)
  const opp = week.teams.find((t) => t.team_key === me?.opp)
  const ready = !!schedule.data && !!players.length && (offset === 1 || !!(me && opp)) && week.cats.length > 0

  // Hesap ~0,3 sn sürer: önce "hesaplanıyor" çizilir, sonra çalışır
  useEffect(() => {
    setResult(null)
    if (!ready) return
    const t = setTimeout(() => {
      const now = new Date()
      setResult(suggestPickups({
        players, team, catNames: week.cats, cats, sched: byTeam(schedule.data!.games), days: weekDays(todayEt(now), offset), slots: startingSlots(rosterSlots), now,
        me: offset === 0 ? me : undefined, opp: offset === 0 ? opp : undefined, weights: priorityWeights(resolved), untouchable,
        rosterSize: rosterLimit, rosterSlots, inclusion,
      }))
    }, 30)
    return () => clearTimeout(t)
  }, [ready, players, team, week, cats, schedule.data, offset, me, opp, resolved, untouchable, rosterLimit, rosterSlots, inclusion])

  if (error && !players.length) return <Alert>{error.message}</Alert>
  if (schedule.error) return <Alert kind="info">{schedule.error.message}</Alert>
  if ((loading && !players.length) || schedule.isLoading) return <div className="text-secondary">Yükleniyor…</div>
  const special = cats.filter((c) => resolved[c] !== 'normal')
  return (
    <>
      <div className="d-flex flex-wrap gap-2 mb-3">
        <div className="fp-segment fp-cal-seg" role="group" aria-label="Hafta">
          {['Bu hafta', 'Gelecek hafta'].map((l, i) => (
            <button key={l} type="button" className={offset === i ? 'active' : ''} aria-pressed={offset === i} onClick={() => setOffset(i)}>{l}</button>
          ))}
        </div>
        <select className="form-select w-auto" aria-label="Takım" value={team} onChange={(e) => setSavedTeam((s) => ({ ...s, [leagueId]: e.target.value }))}>
          {teams.map((t) => <option key={t}>{t}</option>)}
        </select>
      </div>
      <details className="card fp-card p-3 mb-3">
        <summary>
          Kategori öncelikleri{' '}
          <span className="text-secondary small">{special.length ? special.map((c) => `${CAT_LABEL[c]}: ${PRIORITIES.find((p) => p.id === resolved[c])!.label}`).join(', ') : 'hepsi normal'}</span>
        </summary>
        <div className="fp-pick-prio mt-3">
          {cats.map((c) => (
            <div key={c}>
              <span className="small fw-semibold">{CAT_LABEL[c]}</span>
              <div className="fp-segment" role="group" aria-label={`${CAT_LABEL[c]} önceliği`}>
                {PRIORITIES.map((p) => (
                  <button key={p.id} type="button" aria-pressed={resolved[c] === p.id} className={resolved[c] === p.id ? `active fp-seg-${p.id}` : ''}
                    onClick={() => setPriorities((m) => ({ ...m, [wKey]: { ...(m[wKey] ?? {}), [c]: p.id } }))}>{p.label}</button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </details>
      {offset === 0 && me && opp && <p className="text-secondary">Bu haftaki rakibin: <strong className="text-body">{opp.name}</strong></p>}
      {result?.[0] && !result[0].drop && (
        <p className="text-secondary">Kadroda yer var, kimseyi bırakman gerekmiyor. IL'e konabilecek sakatın varsa önce onu IL'e taşı.</p>
      )}
      {!ready ? <Alert kind="info">Bu takımın bu haftaki eşleşmesi bulunamadı.</Alert>
        : !result ? <div className="text-secondary" role="status">Hesaplanıyor…</div>
        : !result.length ? <Alert kind="info">Kadronu belirgin şekilde iyileştiren bir serbest oyuncu yok.</Alert>
        : <div className="fp-pick-grid">{result.map((s) => <PickupCard key={s.add.PLAYER_ID} s={s} week={offset === 0} />)}</div>}
      <p className="small text-secondary mt-3">
        Eklenen oyuncunun maçları yarından itibaren sayılır. {offset === 1 && 'Gelecek haftanın rakibi bilinmediği için ligin ortalama takımına göre hesaplanır. '}
        Uzun vadede çok daha değerli oyuncular ve Takas Önerileri'ndeki dokunulmazların bırakılmaz.
      </p>
    </>
  )
}
