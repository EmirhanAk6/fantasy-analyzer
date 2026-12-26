import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

import { ApiError } from '../api/client'
import { usePlayerGames, usePlayerHistory, usePlayerInjuries } from '../api/hooks'
import type { Player } from '../api/types'
import { availabilitySummary, heatClass, CAT_LABEL, CAT_TITLE, expectedTitle, fmtCat, isExpected, rawVal } from '../lib/stats'
import { seasonAverages } from '../lib/games'
import { stripValue } from '../lib/strip'
import { useAppState } from '../state'
import { ExpectedBadge, InjuryBadge, ZBadge } from './Badges'
import { GameLogTable } from './GameLog'
import { HeatStrip } from './HeatStrip'
import { InclusionToggle } from './Inclusion'
import { Modal } from './Modal'
import { PlayerPhoto } from './PlayerPhoto'

const fmtDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('tr-TR', { day: '2-digit', month: 'short' })

export function PlayerModal({ player }: { player: Player }) {
  const { openPlayer, cats, leagueId, manualInclusionOn } = useAppState()
  const games = usePlayerGames(player.PLAYER_ID, leagueId, true, true)
  const history = usePlayerHistory(player.PLAYER_ID)
  const injuries = usePlayerInjuries(player.PLAYER_ID)
  const noDb = history.error instanceof ApiError && history.error.status === 503
  const points = history.data?.items ?? []

  return (
    <Modal title={<><PlayerPhoto id={player.PLAYER_ID} name={player.PLAYER_NAME} size={48} />{player.PLAYER_NAME} <small className="text-secondary">{player.TEAM_ABBREVIATION} · {player.FANTASY_TEAM}</small></>}
      onClose={() => openPlayer(null)} size="xl">
      <div className="d-flex flex-wrap gap-3 align-items-center mb-3">
        <span>Toplam Z: <ZBadge z={player.TOTAL_Z} /></span>
        <span>GP: {player.GP}</span>
        <span>Kalan sezon beklenen maç: ~{player.GP_ROS}</span>
        <ExpectedBadge player={player} />
        <InjuryBadge player={player} />
        {manualInclusionOn && player.FANTASY_TEAM !== 'Free Agent' && (
          <span className="small">Takım ortalamasına: <InclusionToggle player={player} /></span>
        )}
      </div>
      <div className="d-md-none mb-3">
        <HeatStrip labels={cats.map((c) => CAT_LABEL[c])} cells={cats.map((c) => {
          const z = player[`${c}_Z`] as number | undefined
          return { key: c, value: stripValue(typeof player[c] === 'number' ? (player[c] as number) : null, c),
            cls: typeof z === 'number' ? heatClass(z).replace('fp-heat', '').trim() : '' }
        })} />
        <div className="small text-secondary mt-1">{isExpected(player) ? 'Beklenen' : 'Maç başı'} ortalama · renk kategori Z-skoru</div>
      </div>
      <div className="table-responsive mb-3 d-none d-md-block">
        <table className="table table-sm table-bordered text-center mb-0 small">
          <thead><tr><th></th>{cats.map((c) => <th key={c} title={CAT_TITLE[c]}>{CAT_LABEL[c]}</th>)}</tr></thead>
          <tbody>
            {isExpected(player) && (
              <tr className="text-secondary"><th>Bu sezon</th>{cats.map((c) => <td key={c}>{fmtCat(rawVal(player, c), c, 'avg')}</td>)}</tr>
            )}
            <tr><th>{isExpected(player) ? 'Beklenen' : 'Maç başı'}</th>{cats.map((c) => <td key={c}>{fmtCat(typeof player[c] === 'number' ? (player[c] as number) : null, c, 'avg')}</td>)}</tr>
            <tr><th>Z</th>{cats.map((c) => <td key={c}>{(player[`${c}_Z`] as number)?.toFixed(2) ?? '-'}</td>)}</tr>
          </tbody>
        </table>
      </div>
      {availabilitySummary(player) && (
        <div className="text-secondary small mb-2" title="Kalan maçlarda oynama tahmini: 15+ maçlık kaçırma serileri yok sayılır">
          🗓️ {availabilitySummary(player)}
        </div>
      )}
      {isExpected(player) && <div className="text-secondary small mb-3">{expectedTitle(player)}. Z-skor ve kalan sezon tahmini beklenen ortalamayla.</div>}

      <div className="fp-card p-3 mb-4">
        <GameLogTable season games={games.data?.items} cats={cats} avg={seasonAverages(player, cats)} loading={games.isLoading}
          error={games.error ? (games.error instanceof ApiError && games.error.status === 503 ? 'Maç kayıtları henüz yayınlanmadı.' : games.error.message) : null} />
      </div>

      <h6>📈 Değer geçmişi (son 60 gün)</h6>
      {history.isLoading && <div className="text-secondary">Yükleniyor...</div>}
      {noDb && <div className="text-secondary small">Geçmiş için veritabanı gerekli (.env içinde DATABASE_URL).</div>}
      {history.error && !noDb && <div className="text-warning small">{history.error.message}</div>}
      {history.data && points.length < 2 && (
        <div className="text-secondary small">
          Henüz yeterli kayıt yok ({points.length} gün). Kayıtlar her gün otomatik alınıyor; grafik birkaç gün sonra dolacak.
        </div>
      )}
      {points.length >= 2 && (
        <div style={{ width: '100%', height: 260 }}>
          <ResponsiveContainer>
            <LineChart data={points} margin={{ top: 8, right: 16, bottom: 0, left: -8 }}>
              <CartesianGrid stroke="#444" strokeDasharray="3 3" />
              <XAxis dataKey="date" tickFormatter={fmtDate} stroke="#aaa" fontSize={12} />
              <YAxis stroke="#aaa" fontSize={12} />
              <Tooltip labelFormatter={(d) => fmtDate(String(d))} contentStyle={{ background: '#212529', border: '1px solid #555' }} />
              <Legend />
              <Line type="monotone" dataKey="TOTAL_Z" name="Sezon Z" stroke="#4dabf7" dot={false} strokeWidth={2} />
              <Line type="monotone" dataKey="TOTAL_Z_L15" name="Son 15 gün Z" stroke="#ffc107" dot={false} strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      {!!injuries.data?.items.length && (
        <>
          <h6 className="mt-3">🚑 Sakatlık geçmişi</h6>
          <ul className="small mb-0">
            {/* Ardışık aynı durumları tek satırda göster */}
            {injuries.data.items
              .filter((it, i, arr) => i === 0 || arr[i - 1].status !== it.status || arr[i - 1].type !== it.type)
              .map((it) => (
                <li key={it.date}>
                  {fmtDate(it.date)}: {it.status}{it.type ? ` – ${it.type}` : ''}{it.return_date ? ` (dönüş ${it.return_date})` : ''}
                </li>
              ))}
          </ul>
        </>
      )}
    </Modal>
  )
}
