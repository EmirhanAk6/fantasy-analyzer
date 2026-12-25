import type { Matchup, MatchupList, Player } from '../api/types'
import { Alert } from '../components/Badges'
import { WinBar } from '../components/WinBar'
import { catOf, isTossUp, pctText, projectedStats } from '../lib/projection'
import { readStorage, useStoredState, writeStorage } from '../lib/storage'
import { useWeekProjection, type WeekProjection } from '../lib/useWeekProjection'

function MatchupCard({ m, proj, forecast, leagueId, mine, onCompare }: { onCompare: () => void; m: Matchup; proj: WeekProjection | null; forecast: boolean; leagueId: string; mine: boolean }) {
  const [a, b] = m.teams
  if (!a || !b) return null
  const d = proj?.duel(a.team_key, b.team_key) ?? null
  const names = m.categories.filter((c) => !c.display_only).map((c) => c.name)
  const show = forecast && d
  const [sa, sb] = show ? [projectedStats(a, proj!.teams.get(a.team_key)!, names), projectedStats(b, proj!.teams.get(b.team_key)!, names)] : [a, b]
  // Karşılaştır sekmesi bu iki takımla açılır
  const compare = () => {
    onCompare()
    writeStorage('fp.compareTeam', { ...readStorage<Record<string, string>>('fp.compareTeam', {}), [leagueId]: a.name })
    writeStorage('fp.compareOpp', { ...readStorage<Record<string, string>>('fp.compareOpp', {}), [leagueId]: b.team_key })
  }
  const score = (t: typeof a, exp?: number) => (show ? exp!.toFixed(1) : t.wins)
  return (
    <div className="col-xl-4 col-md-6">
      <div className={`card fp-card fp-match h-100 ${mine ? 'fp-card-mine' : ''}`}>
        <div className="fp-match-head">
          <strong>{a.name}</strong>
          <span className="fp-display">{score(a, d?.expected.w)}<i>–</i>{score(b, d?.expected.l)}</span>
          <strong>{b.name}</strong>
        </div>
        {!show && a.ties > 0 && <div className="text-center small text-secondary">{a.ties} berabere</div>}
        {d && <WinBar odds={d.match} left={a.name} right={b.name} />}
        <table className="table table-sm text-center mb-0">
          <tbody>
            {m.categories.map((c) => {
              if (c.display_only && show) return null
              const cat = catOf(c.name)
              const o = show && cat ? d.cats[cat] : undefined
              const side = o ? (isTossUp(o) ? 'open' : o.win > o.lose ? 'a' : 'b') : c.winner === 'TIE' ? 'open' : c.winner === a.team_key ? 'a' : c.winner === b.team_key ? 'b' : ''
              return (
                <tr key={c.name} className={c.display_only ? 'text-secondary small' : ''}>
                  <td className={side === 'a' ? 'win' : ''}>{sa.stats[c.name] ?? '-'}</td>
                  <th scope="row">{c.name.replace('*', '')}{o && <small className={side === 'open' ? 'open' : ''}>{pctText(o.win >= o.lose ? o.win : o.lose)}</small>}</th>
                  <td className={side === 'b' ? 'win' : ''}>{sb.stats[c.name] ?? '-'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <a className="fp-match-link" href="#karsilastir" onClick={compare}>Ayrıntılı karşılaştır</a>
      </div>
    </div>
  )
}

export function MatchupsView({ data, loading, error, players, leagueId, isCurrent, myTeamId, onCompare }: {
  onCompare: () => void
  data?: MatchupList; loading: boolean; error: Error | null; players: Player[]; leagueId: string; isCurrent: boolean; myTeamId: string | null
}) {
  const proj = useWeekProjection(data, players, isCurrent)
  const [forecast, setForecast] = useStoredState('fp.forecast', false)
  if (error) return <Alert>{error.message}</Alert>
  if (loading) return <div className="text-secondary">Yükleniyor…</div>
  if (data && !data.items.length) return <div className="text-secondary">Bu hafta eşleşme yok.</div>
  return (
    <>
      {proj && <ForecastToggle on={forecast} set={setForecast} />}
      <div className="row g-3 mb-3">
        {data?.items.map((m) => (
          <MatchupCard key={m.teams.map((t) => t.team_key).join('-')} m={m} proj={proj} forecast={forecast} leagueId={leagueId} onCompare={onCompare}
            mine={!!myTeamId && m.teams.some((t) => t.team_key === myTeamId)} />
        ))}
      </div>
      {proj && <ForecastNote />}
    </>
  )
}

export function ForecastToggle({ on, set }: { on: boolean; set: (v: boolean) => void }) {
  return (
    <div className="fp-segment fp-cal-seg d-inline-flex mb-3" role="group" aria-label="Değerler">
      <button type="button" className={on ? '' : 'active'} aria-pressed={!on} onClick={() => set(false)}>Şu an</button>
      <button type="button" className={on ? 'active' : ''} aria-pressed={on} onClick={() => set(true)}>Tahmini sonuç</button>
    </div>
  )
}

export function ForecastNote() {
  return (
    <p className="small text-secondary">
      Tahmin, kalan maçlara ve oyuncu ortalamalarına dayanır; herkesin en iyi kadrosunu dizdiği varsayılır.
    </p>
  )
}
