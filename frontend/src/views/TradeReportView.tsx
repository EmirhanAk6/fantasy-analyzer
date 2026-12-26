import { useTrades } from '../api/hooks'
import type { TradeItem, TradeSide } from '../api/types'
import { Alert } from '../components/Badges'
import { PlayerPhoto } from '../components/PlayerPhoto'
import { CAT_LABEL } from '../lib/stats'
import { useStoredState } from '../lib/storage'
import { fmtReport, reportCard, reportRows, tradeDay, type ReportMode } from '../lib/tradeReport'
import { useAppState } from '../state'
import { CopyCardButton } from '../components/CopyCardButton'

const MODES: [ReportMode, string][] = [['total', 'Toplam'], ['avg', 'Ortalama']]

function Got({ team, from }: { team: string; from: TradeSide }) {
  const { openPlayer } = useAppState()
  return (
    <div>
      <h2 className="fp-report-team">{team}</h2>
      <div className="small text-secondary mb-2">aldığı oyuncular</div>
      {from.gives.map((p) => (
        <button key={p.name} type="button" className="fp-pick-who mb-2" disabled={p.id === null} onClick={() => openPlayer(p.id)}>
          {p.id !== null && <PlayerPhoto id={p.id} name={p.name} size={32} />}
          <span><strong>{p.name}</strong><small>{p.gp} / {p.team_games} maç oynadı</small></span>
        </button>
      ))}
    </div>
  )
}

function TradeCard({ t, mode }: { t: TradeItem; mode: ReportMode }) {
  const { cats } = useAppState()
  return (
    <article className="card fp-card fp-report mb-3">
      <header className="fp-board fp-report-head d-flex align-items-center justify-content-between gap-3">
        <div>
          <small>{tradeDay(t)} takası</small>
          <strong>{t.a.team_name} <i aria-label="ile">⇄</i> {t.b.team_name}</strong>
        </div>
        <CopyCardButton model={reportCard(t, cats, mode)} />
      </header>
      <div className="fp-report-sides">
        <Got team={t.a.team_name} from={t.b} />
        <Got team={t.b.team_name} from={t.a} />
      </div>
      <table className="table fp-trade-table text-center align-middle mb-0">
        <tbody>
          {reportRows(t, cats, mode).map((r) => (
            <tr key={r.cat}>
              <td className={r.winner === 'a' ? 'win' : ''}>{fmtReport(r.a, r.cat, mode)}</td>
              <th scope="row">{CAT_LABEL[r.cat]}</th>
              <td className={r.winner === 'b' ? 'win' : ''}>{fmtReport(r.b, r.cat, mode)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </article>
  )
}

/** Takas karnesi (#takas-karnesi): ligde gerçekleşen takaslar, takastan sonraki toplam ya da ortalamalarla. */
export function TradeReportView({ leagueId }: { leagueId: string }) {
  const { data, error, isLoading } = useTrades(leagueId)
  const [mode, setMode] = useStoredState<ReportMode>('fp.reportMode', 'total')
  if (error) return <Alert>{error.message}</Alert>
  if (isLoading) return <div className="text-secondary">Yükleniyor…</div>
  if (!data?.items.length) return <Alert kind="info">Bu ligde bu sezon gerçekleşmiş takas yok.</Alert>
  return (
    <>
      <div className="btn-group btn-group-sm mb-2" role="group" aria-label="Karne görünümü">
        {MODES.map(([m, label]) => (
          <button key={m} type="button" className={`btn ${mode === m ? 'btn-accent' : 'btn-outline-secondary'}`} aria-pressed={mode === m} onClick={() => setMode(m)}>{label}</button>
        ))}
      </div>
      <p className="text-secondary">{mode === 'avg'
        ? 'Takas gününden bugüne maç başı ortalamalar; birden fazla oyuncu alındıysa ortalamaları toplanır.'
        : 'Takas gününden bugüne toplam istatistikler. Daha çok oyuncu alan ya da oyuncuları daha çok maç oynayan taraf toplamda avantajlıdır.'}</p>
      <div className="fp-report-grid">{data.items.map((t) => <TradeCard key={`${t.at ?? t.date}-${t.a.team_key}-${t.b.team_key}`} t={t} mode={mode} />)}</div>
    </>
  )
}
