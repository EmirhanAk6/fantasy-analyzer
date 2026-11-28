import { useState } from 'react'

import type { Cat, Player, Poll, VoteChoice } from '../api/types'
import { CAT_LABEL, isOut } from '../lib/stats'
import {
  better, fmtSnap, gameCell, gamesAverage, injuryChanged, SNAP_MODES, snapRatioSub, snapTotal, snapVal, timeLeft,
  type SnapInjury, type SnapMode, type SnapPlayer, type Snapshot,
} from '../lib/vote'
import { PlayerPhoto } from './PlayerPhoto'

const STATUS: Record<Poll['status'], [string, string]> = {
  open: ['Oylama sürüyor', 'text-bg-warning'],
  passed: ['GEÇTİ', 'text-bg-success'],
  rejected: ['REDDEDİLDİ', 'text-bg-danger'],
  cancelled: ['İptal edildi', 'text-bg-secondary'],
}

export function PollStatusBadge({ poll }: { poll: Poll }) {
  const [label, cls] = STATUS[poll.status]
  return <span className={`badge ${cls}`}>{label}</span>
}

function InjuryPill({ inj }: { inj: SnapInjury | { status: string; return: string | null; type: string | null } | null }) {
  if (!inj) return <span className="badge text-bg-success ms-1">Sağlıklı</span>
  const season = inj.status === 'Out For Season'
  const label = season ? 'Sezonu kapattı' : isOut(inj.status) ? 'Oynamıyor' : inj.status.toLowerCase().includes('day') ? 'Belirsiz (GTD)' : inj.status
  return (
    <span className={`badge ms-1 ${isOut(inj.status) || season ? 'text-bg-danger' : 'text-bg-warning'}`}>
      🚑 {label}{inj.type ? ` · ${inj.type}` : ''}
    </span>
  )
}

const returnText = (r: string | null, status: string) =>
  status === 'Out For Season' ? '' : r ? `Tahmini dönüş ${r}` : 'Dönüş tarihi belirsiz'

/** Maç kayıtları (son 5, isteğe bağlı 10) + son 5 maç ortalaması / maç başı ortalama karşılaştırması. */
function GameLogs({ p, cats }: { p: SnapPlayer; cats: Cat[] }) {
  const [all, setAll] = useState(false)
  if (!p.games.length) return <tr><td colSpan={cats.length + 1} className="small text-secondary">Maç kaydı yok.</td></tr>
  const shown = p.games.slice(0, all ? 10 : 5)
  const avg5 = gamesAverage(p.games, cats, 5)
  return (
    <>
      {shown.map((g) => (
        <tr key={g.date + g.opp} className="small table-active">
          <td className="text-start ps-4 text-nowrap">
            {g.date.slice(5).split('-').reverse().join('.')} {g.home ? '' : '@'}{g.opp}
            {g.wl && <span className={`ms-1 ${g.wl === 'W' ? 'text-success' : 'text-danger'}`}>{g.wl === 'W' ? 'G' : 'M'}</span>}
            <span className="text-secondary ms-1">{g.MIN ?? 0} dk</span>
          </td>
          {cats.map((c) => <td key={c}>{gameCell(g, c)}</td>)}
        </tr>
      ))}
      <tr className="small table-active">
        <td className="text-start ps-4 text-secondary">Son {Math.min(5, p.games.length)} maç ort.</td>
        {cats.map((c) => {
          const v = avg5[c] ?? null
          const b = better(c, v, snapVal(p, c, 'avg'))
          return <td key={c} className={b === null ? '' : b ? 'text-success' : 'text-danger'}>
            {fmtSnap(v, c, 'avg')}{b === null ? '' : b ? ' ▲' : ' ▼'}
          </td>
        })}
      </tr>
      {p.games.length > 5 && (
        <tr className="small table-active">
          <td colSpan={cats.length + 1} className="text-start ps-4">
            <button className="btn btn-link btn-sm p-0" onClick={() => setAll(!all)}>
              {all ? 'Son 5 maçı göster' : `Son ${Math.min(10, p.games.length)} maçı göster`}
            </button>
          </td>
        </tr>
      )}
    </>
  )
}

function SideTable({ title, side, cats, mode, current }: {
  title: string; side: SnapPlayer[]; cats: Cat[]; mode: SnapMode; current: Map<number, Player>
}) {
  const [open, setOpen] = useState<Record<number, boolean>>({})
  return (
    <div className="mb-3">
      <h6 className="mb-2">{title}</h6>
      <div className="table-responsive">
        <table className="table table-sm table-bordered text-center align-middle mb-0">
          <thead>
            <tr><th className="text-start">Oyuncu</th>{cats.map((c) => <th key={c}>{CAT_LABEL[c]}</th>)}</tr>
          </thead>
          <tbody>
            {side.map((p) => {
              const cur = current.get(p.id)
              return (
                <PlayerRows key={p.id} p={p} cats={cats} mode={mode} open={!!open[p.id]} changed={injuryChanged(p.injury, cur)}
                  onToggle={() => setOpen((o) => ({ ...o, [p.id]: !o[p.id] }))} />
              )
            })}
            {side.length > 1 && (
              <tr className="fw-semibold table-secondary">
                <td className="text-start">Toplam</td>
                {cats.map((c) => (
                  <td key={c}>
                    {fmtSnap(snapTotal(side, c, mode), c, mode)}
                    {snapRatioSub(side, c, mode) && <><br /><small className="text-secondary fw-normal">{snapRatioSub(side, c, mode)}</small></>}
                  </td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function PlayerRows({ p, cats, mode, open, onToggle, changed }: {
  p: SnapPlayer; cats: Cat[]; mode: SnapMode; open: boolean; onToggle: () => void; changed: boolean
}) {
  return (
    <>
      <tr role="button" onClick={onToggle} title="Son maçları göster">
        <td className="text-start text-nowrap">
          <span className="text-secondary me-1">{open ? '▾' : '▸'}</span>
          <PlayerPhoto id={p.id} name={p.name} size={24} />
          <strong>{p.name}</strong> <small className="text-secondary">{p.nba_team} · {p.position}</small>
          {p.injury && <InjuryPill inj={p.injury} />}
          {changed && <span className="badge text-bg-info ms-1" title="Oylama açıldıktan sonra sakatlık durumu değişti">güncellendi</span>}
          <br /><small className="text-secondary">{Math.round(p.stats[mode]?.GP ?? 0)} maç{mode === 'ros' ? ' (beklenen)' : ''}</small>
        </td>
        {cats.map((c) => (
          <td key={c}>
            {fmtSnap(snapVal(p, c, mode), c, mode)}
            {snapRatioSub([p], c, mode) && <><br /><small className="text-secondary">{snapRatioSub([p], c, mode)}</small></>}
          </td>
        ))}
      </tr>
      {open && <GameLogs p={p} cats={cats} />}
    </>
  )
}

/** Sakatlık durumu: oyuncuların kendisi (açılıştaki ve güncel) + NBA takımlarındaki diğer sakatlar. */
function Injuries({ snap, current }: { snap: Snapshot; current: Map<number, Player> }) {
  const traded = [...snap.sides.a, ...snap.sides.b]
  const teams = Object.entries(snap.team_injuries ?? {})
  return (
    <div className="mb-3">
      <h6 className="mb-2">🚑 Sakatlık durumu</h6>
      <ul className="list-unstyled small mb-2">
        {traded.map((p) => {
          const cur = current.get(p.id)
          const changed = injuryChanged(p.injury, cur)
          const now = cur ? (cur.INJ_STATUS ? { status: cur.INJ_STATUS, type: cur.INJ_TYPE, return: cur.INJ_RETURN } : null) : undefined
          const show = changed && now !== undefined ? now : p.injury
          return (
            <li key={p.id} className="mb-1">
              <strong>{p.name}</strong>
              <InjuryPill inj={show} />
              {show && <span className="text-secondary ms-1">{returnText(show.return, show.status)}</span>}
              {changed && <span className="text-info ms-1">(oylama açıldığında: {p.injury ? p.injury.status : 'sağlıklı'})</span>}
            </li>
          )
        })}
      </ul>
      {teams.map(([team, list]) => (
        <div key={team} className="small mb-1">
          <span className="fw-semibold">{team}</span>:{' '}
          {list.length ? list.map((t, i) => (
            <span key={t.name}>{i ? ', ' : ''}{t.name} <span className={isOut(t.status) ? 'text-danger' : 'text-warning'}>{t.status}</span>
              {t.type ? ` (${t.type})` : ''}{t.return ? `, dönüş ${t.return}` : ''}</span>
          )) : <span className="text-secondary">takımda başka sakat yok</span>}
        </div>
      ))}
      <div className="small text-secondary mt-1">Dönüş tarihleri ESPN'in tahminidir.</div>
    </div>
  )
}

function Impact({ snap }: { snap: Snapshot }) {
  if (!snap.impact?.length) return null
  return (
    <div className="mb-3">
      <h6 className="mb-2">Lig sırası etkisi <small className="text-secondary">(maç başı, önce → sonra)</small></h6>
      <div className="table-responsive">
        <table className="table table-sm table-bordered text-center align-middle mb-0 small">
          <thead><tr><th className="text-start">Takım</th>{snap.impact[0].rows.map((r) => <th key={r.cat}>{r.label}</th>)}</tr></thead>
          <tbody>
            {snap.impact.map((t) => (
              <tr key={t.team}>
                <td className="text-start text-nowrap">{t.team}</td>
                {t.rows.map((r) => (
                  <td key={r.cat} className={r.rankAfter < r.rankBefore ? 'text-success' : r.rankAfter > r.rankBefore ? 'text-danger' : ''}
                    title={`${r.before} → ${r.after}`}>
                    {r.rankBefore}→{r.rankAfter}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function VoteBox({ poll, onVote }: { poll: Poll; onVote?: (v: VoteChoice, reason: string) => Promise<void> }) {
  const [choice, setChoice] = useState<VoteChoice | null>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (poll.my_vote) {
    return (
      <div className="alert alert-success mb-0">
        ✅ Oyun kaydedildi: <strong>{poll.my_vote.vote === 'approve' ? 'Onay' : 'Veto'}</strong>
        {poll.my_vote.reason && <> · “{poll.my_vote.reason}”</>}
        {poll.status === 'open' && <div className="small">Sonuç, herkes oy verince ya da süre dolunca açıklanacak.</div>}
      </div>
    )
  }
  if (poll.status !== 'open') return null
  if (poll.is_party) return <div className="alert alert-secondary mb-0 small">Takasın tarafı olduğun için bu oylamada oy veremezsin.</div>
  if (!poll.can_vote || !onVote) return null

  const submit = async () => {
    if (!choice) { setError('Önce Onayla ya da Veto seç.'); return }
    setBusy(true); setError('')
    try { await onVote(choice, reason) } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }
  return (
    <div>
      <div className="d-flex gap-2 mb-2">
        <button className={`btn flex-fill ${choice === 'approve' ? 'btn-success' : 'btn-outline-success'}`} onClick={() => { setChoice('approve'); setError('') }}>✅ Onayla</button>
        <button className={`btn flex-fill ${choice === 'veto' ? 'btn-danger' : 'btn-outline-danger'}`} onClick={() => { setChoice('veto'); setError('') }}>❌ Veto</button>
      </div>
      <textarea className="form-control form-control-sm mb-2" rows={2} maxLength={280} placeholder="Gerekçe (isteğe bağlı, sonuçla birlikte herkes görür)"
        value={reason} onChange={(e) => setReason(e.target.value)} />
      {choice && (
        <div className="alert alert-warning d-flex flex-wrap align-items-center justify-content-between gap-2 py-2 mb-0">
          <span><strong>{choice === 'approve' ? 'Onay' : 'Veto'}</strong> oyun kesinleşecek. Sonra değiştiremezsin.</span>
          <button className="btn btn-sm btn-dark" disabled={busy} onClick={submit}>{busy ? 'Gönderiliyor…' : 'Oyu gönder'}</button>
        </div>
      )}
      {error && <div className="text-danger small mt-1">{error}</div>}
    </div>
  )
}

function Results({ poll }: { poll: Poll }) {
  if (poll.status === 'open' || poll.status === 'cancelled' || !poll.votes) return null
  return (
    <div className="mt-3">
      <h6>Sonuç: {poll.approvals} onay · {poll.vetoes} veto <small className="text-secondary">(geçmesi için {poll.required_approvals} onay)</small></h6>
      <ul className="list-group list-group-flush small">
        {poll.votes.map((v) => (
          <li key={v.team_key} className="list-group-item px-0 py-1 bg-transparent">
            <strong>{v.team_name}</strong>{v.display_name && <span className="text-secondary"> ({v.display_name})</span>}:{' '}
            {v.vote === 'approve' ? <span className="text-success">✅ Onay</span> : v.vote === 'veto' ? <span className="text-danger">❌ Veto</span> : <span className="text-secondary">oy vermedi</span>}
            {v.reason && <span className="text-secondary"> · “{v.reason}”</span>}
            {v.same_network && (
              <span className="badge text-bg-warning ms-1" style={{ cursor: 'help' }}
                title="Bu oy, başka bir takımın oyuyla aynı ağdan (internet adresinden) geldi. Aynı evde ya da aynı mobil operatörde olmak da buna yol açabilir.">
                ⚠ aynı ağ
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Oylama ayrıntısı: takas, oyuncu istatistikleri (tek tek + toplam), maç kayıtları, sakatlık, lig sırası, oy / sonuç. */
export function PollCard({ poll, players, onVote }: {
  poll: Poll; players: Player[]; onVote?: (v: VoteChoice, reason: string) => Promise<void>
}) {
  const [mode, setMode] = useState<SnapMode>('avg')
  const snap = poll.snapshot as Snapshot | undefined
  const current = new Map(players.map((p) => [p.PLAYER_ID, p]))
  const progress = poll.voter_count ? Math.round((poll.votes_cast / poll.voter_count) * 100) : 0
  return (
    <div className="card mb-4">
      <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
        <div>
          <div className="small text-secondary">Takas oylaması #{poll.id}</div>
          <div className="fw-bold">{poll.team_a.team_name} ⇄ {poll.team_b.team_name}</div>
        </div>
        <div className="d-flex align-items-center gap-2">
          {poll.status === 'open' && <span className="badge text-bg-light">⏱ {timeLeft(poll.closes_at)}</span>}
          <PollStatusBadge poll={poll} />
        </div>
      </div>
      <div className="card-body">
        {snap?.sides ? (
          <>
            <div className="btn-group btn-group-sm mb-3" role="group" aria-label="Görünüm">
              {SNAP_MODES.map((m) => (
                <button key={m.id} className={`btn btn-outline-info ${mode === m.id ? 'active' : ''}`} onClick={() => setMode(m.id)}>{m.label}</button>
              ))}
            </div>
            <SideTable title={`${poll.team_a.team_name} verir`} side={snap.sides.a} cats={snap.cats} mode={mode} current={current} />
            <SideTable title={`${poll.team_b.team_name} verir`} side={snap.sides.b} cats={snap.cats} mode={mode} current={current} />
            <div className="small text-secondary mb-3">Oyuncu satırına tıklayınca son maçları açılır. Veriler oylama açıldığı ana aittir.</div>
            <Injuries snap={snap} current={current} />
            <Impact snap={snap} />
          </>
        ) : (
          <div className="mb-3">
            <div>{poll.team_a.team_name} verir: {poll.team_a.gives.map((p) => p.name).join(', ')}</div>
            <div>{poll.team_b.team_name} verir: {poll.team_b.gives.map((p) => p.name).join(', ')}</div>
          </div>
        )}

        {poll.status === 'open' && (
          <div className="mb-3">
            <div className="d-flex justify-content-between small mb-1">
              <span className="text-secondary">Oy durumu</span>
              <strong>{poll.votes_cast}/{poll.voter_count} oy kullanıldı</strong>
            </div>
            <div className="progress" style={{ height: 6 }}><div className="progress-bar" style={{ width: `${progress}%` }} /></div>
            <div className="small text-secondary mt-1">
              🔒 Sonuçlar ve kimin ne oy verdiği oylama bitince görünür. Takasın geçmesi için {poll.required_approvals} onay gerekir.
            </div>
          </div>
        )}
        <VoteBox poll={poll} onVote={onVote} />
        <Results poll={poll} />
      </div>
    </div>
  )
}
