import { useTrades } from '../api/hooks'
import type { TradeItem, TradeSide } from '../api/types'
import { Alert } from '../components/Badges'
import { PlayerPhoto } from '../components/PlayerPhoto'
import { fmtTotal, judge } from '../lib/tradeReport'
import { CAT_LABEL } from '../lib/stats'
import { useAppState } from '../state'

const DATE = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', timeZone: 'UTC' })

function Got({ team, from, win }: { team: string; from: TradeSide; win: boolean }) {
  const { openPlayer } = useAppState()
  return (
    <div>
      <h2 className="fp-report-team">{team}{win && <span className="fp-win ms-2">önde</span>}</h2>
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

function TradeCard({ t }: { t: TradeItem }) {
  const { cats } = useAppState()
  const v = judge(t, cats)
  const verdict = v.winner === 'early' ? 'Karar için erken' : v.winner === 'tie' ? 'Başa baş' : `${v.winner === 'a' ? t.a.team_name : t.b.team_name} önde`
  return (
    <article className="card fp-card fp-report mb-3">
      <header className="fp-board fp-report-head">
        <div><small>{DATE.format(new Date(`${t.date}T12:00:00Z`))} takası</small><strong>{verdict}</strong></div>
        <span className="fp-display" aria-label={`Kategoriler ${v.winsA} ${v.winsB}`}>{v.winsA}<i>–</i>{v.winsB}</span>
      </header>
      <div className="fp-report-sides">
        <Got team={t.a.team_name} from={t.b} win={v.winner === 'a'} />
        <Got team={t.b.team_name} from={t.a} win={v.winner === 'b'} />
      </div>
      <table className="table fp-trade-table text-center align-middle mb-0">
        <tbody>
          {v.rows.map((r) => (
            <tr key={r.cat}>
              <td className={r.winner === 'a' ? 'win' : ''}>{fmtTotal(r.a, r.cat)}</td>
              <th scope="row">{CAT_LABEL[r.cat]}</th>
              <td className={r.winner === 'b' ? 'win' : ''}>{fmtTotal(r.b, r.cat)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </article>
  )
}

/** Takas karnesi (#takas-karnesi): ligde gerçekleşen takaslar, takastan sonraki toplamlarla. */
export function TradeReportView({ leagueId }: { leagueId: string }) {
  const { data, error, isLoading } = useTrades(leagueId)
  if (error) return <Alert>{error.message}</Alert>
  if (isLoading) return <div className="text-secondary">Yükleniyor…</div>
  if (!data?.items.length) return <Alert kind="info">Kayıtlarda bu lig için gerçekleşmiş takas yok. Takaslar günlük kadro kayıtlarından bulunur.</Alert>
  return (
    <>
      <p className="text-secondary">Takas gününden bugüne toplam istatistikler. Daha çok oyuncu alan ya da oyuncuları daha çok maç oynayan taraf toplamda avantajlıdır.</p>
      <div className="fp-report-grid">{data.items.map((t) => <TradeCard key={`${t.date}-${t.a.team_key}-${t.b.team_key}`} t={t} />)}</div>
    </>
  )
}
