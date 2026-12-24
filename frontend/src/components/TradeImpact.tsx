import { useState } from 'react'

import type { Cat, Player } from '../api/types'
import { bridgeText, currentZ, MODE_SHORT, rankColor, rosterBalance, rosterCapacity, tradeImpact, type StatMode, type TeamImpact, type TeamTotals } from '../lib/stats'
import { useAppState } from '../state'
import { InjuryBadge } from './Badges'
import { InclusionToggle } from './Inclusion'
import { PlayerPhoto } from './PlayerPhoto'

const signCls = (good: boolean | null) => (good === null ? 'text-secondary' : good ? 'text-success' : 'text-danger')

function RankChange({ before, after, n }: { before: number; after: number; n: number }) {
  const moved = after - before
  return (
    <span className="text-nowrap">
      <span style={{ color: rankColor(before, n) }}>{before}.</span>
      {' → '}
      <span style={{ color: rankColor(after, n) }} className="fw-bold">{after}.</span>
      {moved !== 0 && <small className={moved < 0 ? 'text-success ms-1' : 'text-danger ms-1'}>{moved < 0 ? `▲${-moved}` : `▼${moved}`}</small>}
    </span>
  )
}

function TeamCard({ t, mine, punts, mode, before }: { t: TeamImpact; mine: boolean; punts: Cat[]; mode: StatMode; before: Player[] }) {
  const [showRoster, setShowRoster] = useState(false)
  const { rosterLimit, rosterSlots, inclusion } = useAppState()
  // Kapasite = aktif yer + IL'e konabilecek sakatlar: sadece kapasiteyi aşan kısım bırakılmalı; boş yeri olan takım bırakmadan alır
  const after = t.roster.map((r) => r.player)
  const capBefore = rosterCapacity(before, rosterLimit, rosterSlots, inclusion), capAfter = rosterCapacity(after, rosterLimit, rosterSlots, inclusion)
  const { drops } = rosterBalance(before.length, after.length, capBefore, capAfter)
  const slotText = rosterSlots ? `${rosterLimit} aktif + ${rosterSlots.il} IL` : `${rosterLimit} aktif`
  const zDiff = Math.round((t.after.z - t.before.z) * 100) / 100
  const sizeDiff = t.after.players - t.before.players
  const n = t.leagueSize
  const hasLimitEffect = t.rows.some((r) => r.limitEffect !== null)

  return (
    <div className="col-lg-6">
      <div className={`fp-card h-100 ${mine ? 'fp-card-mine' : ''}`}>
        <div className="p-3">
          <div className="d-flex justify-content-between align-items-start gap-2 mb-2">
            <div>
              <strong>{t.team}</strong>{mine && <span className="badge bg-primary ms-2">Benim</span>}
              <div className="small text-secondary">
                Lig sırası (Z) <RankChange before={t.zRankBefore} after={t.zRankAfter} n={n} />
                {' · '}{t.before.players} → {t.after.players} oyuncu{sizeDiff !== 0 && ` (${sizeDiff > 0 ? '+' : ''}${sizeDiff})`}
              </div>
            </div>
            <div className="text-end text-nowrap">
              <div className="fp-display fs-3 lh-1 tabular"><span className="text-secondary">{t.before.z.toFixed(2)} →</span> {t.after.z.toFixed(2)}</div>
              <div className={`small fw-semibold ${signCls(Math.abs(zDiff) < 0.005 ? null : zDiff > 0)}`}>{zDiff > 0 ? '+' : ''}{zDiff.toFixed(2)} toplam Z</div>
            </div>
          </div>
          {t.after.excluded > 0 && (
            <div className="small text-secondary mb-2">
              {t.after.excluded} oyuncu {mode === 'ros' ? "kalan sezona ve Z'ye" : "ortalamaya ve Z'ye"} katılmadı (lig karşılaştırmasıyla aynı seçimler)
              {t.after.dropped.length > 0 && <>; bunlardan {t.after.dropped.length} oyuncu kadro sınırı nedeniyle (✂){mode === 'ros' && t.after.dropped.some((d) => d.bridge > 0) ? ', sakat dönene kadar köprü olarak sayıldı' : ''}</>}.
            </div>
          )}

          {drops > 0 && (
            <div className="alert alert-warning py-1 px-2 small mb-2">
              Kadro {before.length} → {after.length}, kapasite {capAfter} ({slotText}; IL'e sadece uygun sakatlar): takası onaylamak için {drops} oyuncu
              bırakman ya da uygun bir sakatı IL'e koyman gerekir.
              {' '}Ayarlar'da "Kadro sınırı uygula" açıksa en düşük Z'li oyuncular toplamdan otomatik çıkarılır.
            </div>
          )}
          {drops === 0 && after.length > before.length && (
            <div className="alert alert-info py-1 px-2 small mb-2">
              Kadro {before.length} → {after.length}, kapasite {capAfter} ({slotText}): boş yer olduğu için oyuncu bırakman gerekmiyor
              {after.length > rosterLimit ? ' (fazlası IL\'e uygun sakatlarla karşılanıyor; onları IL\'e koyman gerekir)' : ''}.
            </div>
          )}
          {sizeDiff < 0 && (
            <div className="alert alert-info py-1 px-2 small mb-2">
              Kadroda {-sizeDiff} boş yer açılıyor; free agent'tan oyuncu alabilirsin.
            </div>
          )}

          {(t.limitChanges.nowDropped.length > 0 || t.limitChanges.restored.length > 0) && (
            <div className="alert alert-secondary py-1 px-2 small mb-2">
              <strong>✂ Kadro sınırı takasla değişti:</strong>
              {t.limitChanges.nowDropped.length > 0 && <> artık sayılmıyor: {t.limitChanges.nowDropped.map((p) => p.PLAYER_NAME).join(', ')}.</>}
              {t.limitChanges.restored.length > 0 && <> tekrar sayılıyor: {t.limitChanges.restored.map((p) => p.PLAYER_NAME).join(', ')}.</>}
              {' '}Farkın bu kısmı "✂ etkisi" sütununda.
            </div>
          )}

          <table className="table table-sm text-center align-middle mb-2 small tabular">
            <thead>
              <tr>
                <th className="text-start">Kat.</th>
                <th>Önce</th>
                <th>Sonra</th>
                <th>Fark</th>
                {hasLimitEffect && <th title="Farkın kadro sınırından gelen kısmı (çıkan / geri gelen oyuncular, köprü payları); kalanı takasın kendisi">✂ etkisi</th>}
                <th>Lig sırası</th>
              </tr>
            </thead>
            <tbody>
              {t.rows.map((r) => (
                <tr key={r.cat} className={r.punted ? 'opacity-50' : ''}>
                  <td className="text-start fw-bold">{r.label}{r.punted && <small className="text-secondary"> (punt)</small>}</td>
                  <td className="text-secondary">{r.before}</td>
                  <td>{r.after}</td>
                  <td className={signCls(r.good)}>{r.diff}</td>
                  {hasLimitEffect && <td className="text-secondary">{r.limitEffect ?? '–'}</td>}
                  <td><RankChange before={r.rankBefore} after={r.rankAfter} n={n} /></td>
                </tr>
              ))}
            </tbody>
          </table>

          <button className="btn btn-sm btn-outline-secondary w-100" onClick={() => setShowRoster((v) => !v)}>
            {showRoster ? 'Kadroyu gizle' : 'Takas sonrası kadroyu göster'}
          </button>
          {showRoster && (
            <ul className="list-group list-group-flush border rounded mt-2 small">
              {t.roster.map(({ player: p, incoming, counted, dropped }) => (
                <RosterLine key={p.PLAYER_ID} p={p} tag={incoming ? 'in' : null} punts={punts} mode={mode} counted={counted} dropped={dropped} />
              ))}
              {t.outgoing.map((p) => <RosterLine key={p.PLAYER_ID} p={p} tag="out" punts={punts} mode={mode} />)}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}

function RosterLine({ p, tag, punts, mode, counted = true, dropped = null }: {
  p: Player; tag: 'in' | 'out' | null; punts: Cat[]; mode: StatMode; counted?: boolean
  dropped?: TeamTotals['dropped'][number] | null
}) {
  const { cats } = useAppState()
  return (
    <li className={`list-group-item d-flex align-items-center gap-2 py-1 ${tag === 'out' ? 'text-decoration-line-through text-secondary' : ''}`}>
      {tag === 'in' && <span className="badge bg-success">Gelen</span>}
      {tag === 'out' && <span className="badge bg-danger">Giden</span>}
      <PlayerPhoto id={p.PLAYER_ID} name={p.PLAYER_NAME} size={24} />
      <span className="flex-grow-1">
        <strong>{p.PLAYER_NAME}</strong> <span className="text-secondary">{p.TEAM_ABBREVIATION} ~ {p.POSITION}</span>
        <InjuryBadge player={p} />
        {tag !== 'out' && <InclusionToggle player={p} />}
        {dropped && tag !== 'out' && <small className="text-secondary ms-1" title={bridgeText(dropped)}>(✂ kadro sınırı{dropped.bridge > 0 ? ', köprü' : ''})</small>}
        {!counted && !dropped && tag !== 'out' && <small className="text-secondary ms-1">(toplama katılmıyor)</small>}
      </span>
      <span className={`font-monospace ${counted ? '' : 'text-secondary'}`}>{currentZ(p, punts, mode, cats).toFixed(2)}</span>
    </li>
  )
}

/** Takas sonrası takım durumu: seçili iki takımın kategori toplamları ve lig sıraları, önce / sonra. */
export function TradeImpact({ players, receive, give, myTeam, otherTeam, giveTo, myTeamName, punts, mode }: {
  players: Player[]; receive: number[]; give: number[]; myTeam: string; otherTeam: string; giveTo: Record<number, string>
  myTeamName: string | null; punts: Cat[]; mode: StatMode
}) {
  const { cats, inclusion } = useAppState()
  const impacts = tradeImpact(players, receive, give, myTeam, otherTeam, punts, mode, giveTo, cats, inclusion)
  return (
    <div className="mt-4">
      <h2 className="fs-4 mb-1">Takas sonrası takım durumu</h2>
      <p className="small text-secondary mb-2">
        Takım toplamları ({MODE_SHORT[mode]}) ve ligdeki sıralar; sıralar takastan sonra tüm lig yeniden hesaplanarak bulunur.
        Lig karşılaştırmasındaki seçimler geçerli: varsayılan olarak 3 maçtan fazla kaçıracak sakatlar takımın Z'sine, maç başı ve
        kalan sezon toplamlarına katılmaz; Σ düğmesiyle oyuncu bazında, menüdeki Ayarlar'dan hepsi için değiştirebilirsin.
      </p>
      {impacts.length === 0 ? (
        <div className="alert alert-secondary small mb-0">Takım durumunu görmek için en az bir tarafta ligdeki bir takımı seç.</div>
      ) : (
        <div className="row g-3">
          {impacts.map((t) => <TeamCard key={t.team} t={t} mine={t.team === myTeamName} punts={punts} mode={mode} before={players.filter((p) => p.FANTASY_TEAM === t.team)} />)}
        </div>
      )}
    </div>
  )
}
