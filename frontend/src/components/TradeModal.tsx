import { useEffect } from 'react'

import type { Player } from '../api/types'
import { countedOnly, countsForTeam, currentZ, fantasyTeams, FREE_AGENT, giveTarget, MODE_SHORT, teamRoster, tradeCategories } from '../lib/stats'
import { useAppState } from '../state'
import { InjuryBadge, TrendBadge } from './Badges'
import { ModeToggle } from './Filters'
import { InclusionSwitch, InclusionToggle, RosterLimitSwitch } from './Inclusion'
import { Modal } from './Modal'
import { OpenPollButton } from './OpenPollButton'
import { PlayerPhoto } from './PlayerPhoto'
import { TradeImpact } from './TradeImpact'

type Side = 'A' | 'B'

/** Verilen oyuncunun gideceği takım */
function DestBadge({ team }: { team: string }) {
  return team
    ? <span className="badge text-bg-secondary ms-1" title="Bu oyuncunun gideceği takım">→ {team}</span>
    : <span className="badge text-bg-warning ms-1" title="Karşı takım seçilmedi">→ ?</span>
}

export function TradeModal({ players, myTeamName }: { players: Player[]; myTeamName: string | null }) {
  const {
    tradeA, tradeB, giveTo, addToTrade, removeFromTrade, tradeTeams, setTradeTeam, setTradeOpen, statMode: mode, punts, cats, inclusion,
  } = useAppState()
  const byId = new Map(players.map((p) => [p.PLAYER_ID, p]))
  const teamA = tradeA.map((id) => byId.get(id)).filter((p): p is Player => !!p)
  const teamB = tradeB.map((id) => byId.get(id)).filter((p): p is Player => !!p)
  // Ortalamaya katılmayan (Σ ✗) oyuncular takas karşılaştırmasına da girmez (lig tablosuyla aynı seçimler)
  const countedA = countedOnly(teamA, inclusion)
  const countedB = countedOnly(teamB, inclusion)
  const zA = countedA.reduce((s, p) => s + currentZ(p, punts, mode, cats), 0)
  const zB = countedB.reduce((s, p) => s + currentZ(p, punts, mode, cats), 0)
  const diff = zA - zB
  const empty = !teamA.length && !teamB.length
  const injured = [...teamA.map((p) => ['A', p] as const), ...teamB.map((p) => ['B', p] as const)].filter(([, p]) => p.INJ_STATUS)

  const teams = fantasyTeams(players)
  const valid = (t: string) => t === FREE_AGENT || teams.includes(t)
  // Lig değişince seçim geçersiz kalabilir; B tarafı varsayılan olarak benim takımım
  const selA = valid(tradeTeams.A) ? tradeTeams.A : ''
  const selB = valid(tradeTeams.B) ? tradeTeams.B : myTeamName && teams.includes(myTeamName) ? myTeamName : ''
  useEffect(() => {
    if (selB && selB !== tradeTeams.B) setTradeTeam('B', selB)
  }, [selB, tradeTeams.B, setTradeTeam])

  const side = (key: Side, label: string, cls: string, team: string, picked: Player[], z: number) => {
    const roster = teamRoster(players, team, punts, mode, cats)
    const pickedIds = new Set(picked.map((p) => p.PLAYER_ID))
    // Oyuncu tablosundan eklenmiş, seçili takımda olmayan oyuncular
    const others = picked.filter((p) => p.FANTASY_TEAM !== team)
    return (
      <div className={`col-md-6 ${key === 'A' ? 'border-end' : ''}`}>
        <h5 className={`${cls} text-center`}>{label}</h5>
        <select className="form-select form-select-sm mb-2" value={team} onChange={(e) => setTradeTeam(key, e.target.value)}>
          <option value="">— Takım seç —</option>
          {teams.map((t) => <option key={t} value={t}>{t}{t === myTeamName ? ' (Benim)' : ''}</option>)}
          <option value={FREE_AGENT}>Free Agent</option>
        </select>

        {team ? (
          <div className="list-group list-group-flush border rounded mb-2" style={{ maxHeight: 300, overflowY: 'auto' }}>
            {roster.length === 0 && <div className="list-group-item small text-secondary">Bu takımda eşleşen oyuncu yok.</div>}
            {roster.map((p) => {
              const on = pickedIds.has(p.PLAYER_ID)
              return (
                <label key={p.PLAYER_ID} className={`list-group-item list-group-item-action d-flex align-items-center gap-2 py-1 small ${on ? 'active' : ''}`}>
                  <input type="checkbox" className="form-check-input m-0" checked={on}
                    onChange={() => (on ? removeFromTrade(key, p.PLAYER_ID) : addToTrade(key, p.PLAYER_ID))} />
                  <PlayerPhoto id={p.PLAYER_ID} name={p.PLAYER_NAME} size={24} />
                  <span className="flex-grow-1">
                    <strong>{p.PLAYER_NAME}</strong> <span className="text-secondary">{p.TEAM_ABBREVIATION} ~ {p.POSITION}</span>
                    <TrendBadge player={p} punts={punts} />
                    <InjuryBadge player={p} />
                    <InclusionToggle player={p} />
                    {key === 'B' && on && <DestBadge team={giveTarget(p.PLAYER_ID, selA, giveTo)} />}
                  </span>
                  <span className={`font-monospace ${countsForTeam(p, inclusion) ? '' : 'text-secondary text-decoration-line-through'}`}
                    title={countsForTeam(p, inclusion) ? '' : 'Ortalamaya katılmıyor: takas karşılaştırmasına girmez'}>
                    {currentZ(p, punts, mode, cats).toFixed(2)}
                  </span>
                </label>
              )
            })}
          </div>
        ) : (
          <div className="small text-secondary text-center mb-2">Kadroyu görmek için takım seç.</div>
        )}

        {others.length > 0 && (
          <ul className="list-unstyled small mb-2">
            <li className="text-secondary">Diğer takımlardan eklenenler:</li>
            {others.map((p) => (
              <li key={p.PLAYER_ID} className="mb-1">
                <PlayerPhoto id={p.PLAYER_ID} name={p.PLAYER_NAME} size={22} />
                <strong>{p.PLAYER_NAME}</strong> <small className="text-secondary">{p.FANTASY_TEAM}</small>
                <InjuryBadge player={p} />
                {p.FANTASY_TEAM !== FREE_AGENT && <InclusionToggle player={p} />}
                {key === 'B' && <DestBadge team={giveTarget(p.PLAYER_ID, selA, giveTo)} />} ({currentZ(p, punts, mode, cats).toFixed(2)})
                <button className="btn btn-sm text-danger py-0" title="Çıkar" onClick={() => removeFromTrade(key, p.PLAYER_ID)}>[x]</button>
              </li>
            ))}
          </ul>
        )}

        <div className="text-center">
          <h2 className="mb-0">{z.toFixed(2)}</h2>
          <p className="text-secondary small mb-0">
            Toplam Z-Skor · {picked.length} oyuncu
            {picked.some((p) => !countsForTeam(p, inclusion)) && <> · {picked.filter((p) => !countsForTeam(p, inclusion)).length} katılmıyor (Σ ✗)</>}
          </p>
        </div>
      </div>
    )
  }

  return (
    <Modal title="⚖️ Takas Analizörü" size="xl" onClose={() => setTradeOpen(false)}>
      <div className="row">
        {side('A', 'Takım A (Senin Aldıkların)', 'text-success', selA, teamA, zA)}
        {side('B', 'Takım B (Senin Verdiklerin)', 'text-danger', selB, teamB, zB)}
      </div>
      <div className="d-flex flex-wrap justify-content-center align-items-center gap-3 mt-3">
        <ModeToggle variant="light" />
        <InclusionSwitch id="incTrade" />
        <RosterLimitSwitch id="limitTrade" />
      </div>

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
        <div className="alert alert-info text-center mt-3 mb-0">
          Henüz takasa oyuncu eklenmedi. İki tarafta takım seçip oyuncuları işaretle (ya da oyuncu tablosundaki A / B düğmelerini kullan).
        </div>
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
                {tradeCategories(countedA, countedB, mode, cats).map((r) => (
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
          <TradeImpact players={players} receive={tradeA} give={tradeB} myTeam={selB} otherTeam={selA} giveTo={giveTo}
            myTeamName={myTeamName} punts={punts} mode={mode} />
          <OpenPollButton players={players} teamA={selA} teamB={selB} gaveA={teamA} gaveB={teamB} />
        </>
      )}
    </Modal>
  )
}
