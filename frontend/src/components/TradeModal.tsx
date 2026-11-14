import type { Player } from '../api/types'
import { currentZ, MODE_SHORT, tradeCategories } from '../lib/stats'
import { useAppState } from '../state'
import { InjuryBadge, TrendBadge } from './Badges'
import { ModeToggle } from './Filters'
import { Modal } from './Modal'

export function TradeModal({ players }: { players: Player[] }) {
  const { tradeA, tradeB, removeFromTrade, setTradeOpen, statMode: mode, punts } = useAppState()
  const byId = new Map(players.map((p) => [p.PLAYER_ID, p]))
  const teamA = tradeA.map((id) => byId.get(id)).filter((p): p is Player => !!p)
  const teamB = tradeB.map((id) => byId.get(id)).filter((p): p is Player => !!p)
  const zA = teamA.reduce((s, p) => s + currentZ(p, punts, mode), 0)
  const zB = teamB.reduce((s, p) => s + currentZ(p, punts, mode), 0)
  const diff = zA - zB
  const empty = !teamA.length && !teamB.length
  const injured = [...teamA.map((p) => ['A', p] as const), ...teamB.map((p) => ['B', p] as const)].filter(([, p]) => p.INJ_STATUS)

  const side = (label: string, cls: string, team: Player[], z: number, key: 'A' | 'B') => (
    <div className={`col-md-6 ${key === 'A' ? 'border-end' : ''}`}>
      <h4 className={cls}>{label}</h4>
      <h2>{z.toFixed(2)}</h2>
      <p className="text-secondary">Toplam Z-Skor</p>
      <ul className="list-unstyled text-start px-3">
        {team.map((p) => (
          <li key={p.PLAYER_ID}>
            <strong>{p.PLAYER_NAME}</strong>
            <TrendBadge player={p} punts={punts} />
            <InjuryBadge player={p} /> ({currentZ(p, punts, mode).toFixed(2)})
            <button className="btn btn-sm text-danger py-0" title="Çıkar" onClick={() => removeFromTrade(key, p.PLAYER_ID)}>[x]</button>
          </li>
        ))}
      </ul>
    </div>
  )

  return (
    <Modal title="⚖️ Takas Analizörü" onClose={() => setTradeOpen(false)}>
      <div className="row text-center">
        {side('Takım A (Senin Aldıkların)', 'text-success', teamA, zA, 'A')}
        {side('Takım B (Senin Verdiklerin)', 'text-danger', teamB, zB, 'B')}
      </div>
      <div className="text-center mt-3"><ModeToggle variant="light" /></div>

      {injured.length > 0 && (
        <div className="alert alert-warning mt-3 mb-0 small">
          <strong>🚑 Takasta sakat oyuncu var:</strong>
          <ul className="mb-1">
            {injured.map(([s, p]) => (
              <li key={`${s}${p.PLAYER_ID}`}>
                Takım {s}: <strong>{p.PLAYER_NAME}</strong> – {p.INJ_STATUS}
                {p.INJ_TYPE ? ` (${p.INJ_TYPE})` : ''}{p.INJ_RETURN ? `, dönüş ${p.INJ_RETURN}` : ''}
                {p.GP_MISSED_INJ ? `, ~${p.GP_MISSED_INJ} maç kaçıracak` : ''}
              </li>
            ))}
          </ul>
          Sakatlığın etkisini görmek için <strong>Kalan Sezon (Tahmin)</strong> görünümüne geç; kaçırılacak maçlar orada düşülüyor.
        </div>
      )}

      {empty ? (
        <div className="alert alert-info text-center mt-3 mb-0">Henüz takasa oyuncu eklenmedi. Oyuncu tablosundaki A / B düğmelerini kullan.</div>
      ) : (
        <>
          <div className={`alert text-center mt-3 mb-0 ${diff > 0.005 ? 'alert-success' : diff < -0.005 ? 'alert-danger' : 'alert-warning'}`}>
            {diff > 0.005 ? <><strong>Takım A Kazanıyor!</strong> (+{diff.toFixed(2)} Z-Skor)</>
              : diff < -0.005 ? <><strong>Takım B Kazanıyor!</strong> ({diff.toFixed(2)} Z-Skor)</>
              : 'Tamamen Eşit Bir Takas (Z-Skor)'}
          </div>
          <div className="table-responsive mt-4">
            <table className="table table-sm table-bordered text-center mb-0">
              <thead>
                <tr>
                  <th>Kategori</th>
                  <th>Takım A <small className="text-secondary">({MODE_SHORT[mode]})</small></th>
                  <th>Takım B <small className="text-secondary">({MODE_SHORT[mode]})</small></th>
                  <th>Fark (A - B)</th>
                </tr>
              </thead>
              <tbody>
                {tradeCategories(teamA, teamB, mode).map((r) => (
                  <tr key={r.label}>
                    <td className="fw-bold">{r.label}</td>
                    <td>{r.a}{r.subA && <><br /><small className="text-secondary">{r.subA}</small></>}</td>
                    <td>{r.b}{r.subB && <><br /><small className="text-secondary">{r.subB}</small></>}</td>
                    <td className={r.good === null ? 'text-secondary' : r.good ? 'text-success' : 'text-danger'}>{r.diff}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Modal>
  )
}
