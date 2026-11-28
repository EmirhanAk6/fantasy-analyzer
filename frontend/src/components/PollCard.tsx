import { useState } from 'react'

import type { Cat, Player, Poll, VoteChoice } from '../api/types'
import { CAT_LABEL, isOut, isPct } from '../lib/stats'
import {
  better, fmtSnap, gameCell, gamesAverage, gamesLeft, injuryChanged, packageCompare, returnText, SNAP_MODES, snapRatioSub, snapTotal,
  snapVal, timeLeft, type SnapInjury, type SnapMode, type SnapPlayer, type Snapshot,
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

/** Mobilde istatistik ızgarası: yatay kaydırma yerine 3 sütun (kategori adı + değer + isabet/deneme). */
function StatGrid({ cats, value, sub, highlight }: {
  cats: Cat[]; value: (c: Cat) => string; sub?: (c: Cat) => string | null; highlight?: (c: Cat) => string
}) {
  return (
    <div className="row row-cols-3 g-1 text-center mt-1">
      {cats.map((c) => (
        <div key={c} className="col">
          <div className="rounded py-1 bg-body-tertiary h-100">
            <div className="text-secondary" style={{ fontSize: 11 }}>{CAT_LABEL[c]}</div>
            <div className={`fw-semibold ${highlight?.(c) ?? ''}`}>{value(c)}</div>
            {sub?.(c) && <div className="text-secondary" style={{ fontSize: 10 }}>{sub(c)}</div>}
          </div>
        </div>
      ))}
    </div>
  )
}

/** Mobilde maç kayıtları: her maç bir satır başlığı + kategoriler tek sırada (dar sütunlar, kaydırma yok). */
function MobileGames({ p, cats }: { p: SnapPlayer; cats: Cat[] }) {
  const [all, setAll] = useState(false)
  if (!p.games.length) return <div className="small text-secondary mt-2">Maç kaydı yok.</div>
  const shown = p.games.slice(0, all ? 10 : 5)
  const avg5 = gamesAverage(p.games, cats, 5)
  const grid = { display: 'grid', gridTemplateColumns: `repeat(${cats.length}, minmax(0, 1fr))`, fontSize: 11, textAlign: 'center' as const }
  return (
    <div className="mt-2 border-top pt-2" onClick={(e) => e.stopPropagation()}>
      <div style={grid} className="text-secondary">{cats.map((c) => <div key={c}>{CAT_LABEL[c]}</div>)}</div>
      {shown.map((g) => (
        <div key={g.date + g.opp} className="py-1 border-bottom">
          <div style={{ fontSize: 11 }} className="text-secondary">
            {g.date.slice(5).split('-').reverse().join('.')} {g.home ? '' : '@'}{g.opp}
            {g.wl && <span className={`ms-1 ${g.wl === 'W' ? 'text-success' : 'text-danger'}`}>{g.wl === 'W' ? 'G' : 'M'}</span>} · {g.MIN ?? 0} dk
          </div>
          <div style={grid}>{cats.map((c) => <div key={c}>{gameCell(g, c)}</div>)}</div>
        </div>
      ))}
      <div className="py-1">
        <div style={{ fontSize: 11 }} className="text-secondary">Son {Math.min(5, p.games.length)} maç ortalaması (maç başına göre ▲▼)</div>
        <div style={grid}>
          {cats.map((c) => {
            const v = avg5[c] ?? null
            const b = better(c, v, snapVal(p, c, 'avg'))
            // Dar sütunda yüzdeler tam sayı (44%), iki satıra taşmasın
            const text = v !== null && isPct(c) ? `${Math.round(v * 100)}%` : fmtSnap(v, c, 'avg')
            return <div key={c} className={b === null ? '' : b ? 'text-success' : 'text-danger'}>{text}</div>
          })}
        </div>
      </div>
      {p.games.length > 5 && (
        <button className="btn btn-link btn-sm p-0" onClick={() => setAll(!all)}>
          {all ? 'Son 5 maçı göster' : `Son ${Math.min(10, p.games.length)} maçı göster`}
        </button>
      )}
    </div>
  )
}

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
  const toggle = (id: number) => setOpen((o) => ({ ...o, [id]: !o[id] }))
  return (
    <div className="mb-3">
      <h6 className="mb-2">{title}</h6>
      {/* Mobil: oyuncu kartları, istatistikler 3 sütunlu ızgarada */}
      <div className="d-md-none">
        {side.map((p) => (
          <div key={p.id} className="border rounded p-2 mb-2" role="button" onClick={() => toggle(p.id)}>
            <div className="d-flex align-items-center flex-wrap gap-1">
              <span className="text-secondary">{open[p.id] ? '▾' : '▸'}</span>
              <PlayerPhoto id={p.id} name={p.name} size={24} />
              <strong>{p.name}</strong> <small className="text-secondary">{p.nba_team} · {p.position}</small>
              {p.injury && <InjuryPill inj={p.injury} />}
              {injuryChanged(p.injury, current.get(p.id)) && <span className="badge text-bg-info">güncellendi</span>}
              <small className="text-secondary ms-auto">{Math.round(p.stats[mode]?.GP ?? 0)} maç</small>
            </div>
            <StatGrid cats={cats} value={(c) => fmtSnap(snapVal(p, c, mode), c, mode)} sub={(c) => snapRatioSub([p], c, mode)} />
            {open[p.id] && <MobileGames p={p} cats={cats} />}
          </div>
        ))}
        {side.length > 1 && (
          <div className="border border-info rounded p-2 mb-2">
            <strong>📦 Toplam</strong> <small className="text-secondary">({side.length} oyuncu)</small>
            <StatGrid cats={cats} value={(c) => fmtSnap(snapTotal(side, c, mode), c, mode)} sub={(c) => snapRatioSub(side, c, mode)} />
          </div>
        )}
      </div>
      <div className="table-responsive d-none d-md-block">
        <table className="table table-sm table-bordered text-center align-middle mb-0">
          <thead>
            <tr><th className="text-start">Oyuncu</th>{cats.map((c) => <th key={c}>{CAT_LABEL[c]}</th>)}</tr>
          </thead>
          <tbody>
            {side.map((p) => {
              const cur = current.get(p.id)
              return (
                <PlayerRows key={p.id} p={p} cats={cats} mode={mode} open={!!open[p.id]} changed={injuryChanged(p.injury, cur)}
                  onToggle={() => toggle(p.id)} />
              )
            })}
            {side.length > 1 && (
              <tr className="fw-semibold table-info">
                <td className="text-start">📦 Toplam <small className="fw-normal">({side.length} oyuncu)</small></td>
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

/** Paket karşılaştırması: iki tarafın verdiklerinin toplamı kategori kategori, kazanan taraf vurgulu. Mobilde de kaydırmasız. */
function PackageCompare({ poll, snap, mode }: { poll: Poll; snap: Snapshot; mode: SnapMode }) {
  const rows = packageCompare(snap.sides.a, snap.sides.b, snap.cats, mode)
  const winsA = rows.filter((r) => r.winner === 'a').length
  const winsB = rows.filter((r) => r.winner === 'b').length
  const cell = (v: number | null, sub: string | null, win: boolean, c: Cat) => (
    <td className={win ? '' : 'text-secondary'}>
      <span className={win ? 'fp-win' : ''}>{fmtSnap(v, c, mode)}</span>
      {sub && <div className="text-secondary fw-normal" style={{ fontSize: 11 }}>{sub}</div>}
    </td>
  )
  return (
    <div className="mb-3">
      <h6 className="mb-1">📦 Paket karşılaştırması</h6>
      <div className="small mb-1">
        Önde olduğu kategori: <strong>{poll.team_a.team_name} {winsA}</strong> · <strong>{poll.team_b.team_name} {winsB}</strong>
      </div>
      <div className="small text-secondary mb-2">
        Her sütun o takımın verdiği oyuncuların toplamı ({SNAP_MODES.find((m) => m.id === mode)?.label.toLocaleLowerCase('tr-TR')}).
        Yüzdeler toplam isabet / toplam denemeden.
      </div>
      <table className="table table-sm table-borderless text-center align-middle mb-3" style={{ maxWidth: 560 }}>
        <thead>
          <tr>
            <th className="small" style={{ width: "40%", wordBreak: "break-word" }}>{poll.team_a.team_name}</th>
            <th className="text-secondary fw-normal">Kategori</th>
            <th className="small" style={{ width: "40%", wordBreak: "break-word" }}>{poll.team_b.team_name}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.cat}>
              {cell(r.a, r.subA, r.winner === 'a', r.cat)}
              <td className="text-secondary small">{CAT_LABEL[r.cat]}</td>
              {cell(r.b, r.subB, r.winner === 'b', r.cat)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Sakatlık durumu: oyuncuların kendisi (açılıştaki ve güncel) + NBA takımlarındaki diğer sakatlar. */
function Injuries({ snap, current, players }: { snap: Snapshot; current: Map<number, Player>; players: Player[] }) {
  const traded = [...snap.sides.a, ...snap.sides.b]
  const teams = Object.entries(snap.team_injuries ?? {})
  const byName = new Map(players.map((p) => [p.PLAYER_NAME, p]))
  return (
    <div className="mb-3">
      <h6 className="mb-2">🚑 Sakatlık durumu</h6>
      <ul className="list-unstyled small mb-2">
        {traded.map((p) => {
          const cur = current.get(p.id)
          const changed = injuryChanged(p.injury, cur)
          // Güncel veri varsa dönüşe kalan maç bugüne göre (oylama sürerken azalır)
          const now = cur ? (cur.INJ_STATUS ? { status: cur.INJ_STATUS, type: cur.INJ_TYPE, return: cur.INJ_RETURN, games_left: gamesLeft(cur) } : null) : undefined
          const show = now !== undefined ? now : p.injury
          return (
            <li key={p.id} className="mb-1">
              <strong>{p.name}</strong>
              <InjuryPill inj={show} />
              {show && <span className="ms-1">{returnText(show)}</span>}
              {changed && <span className="text-info ms-1">(oylama açıldığında: {p.injury ? p.injury.status : 'sağlıklı'})</span>}
            </li>
          )
        })}
      </ul>
      {teams.map(([team, list]) => (
        <div key={team} className="small mb-1">
          <span className="fw-semibold">{team}</span>:{' '}
          {list.length ? (
            <ul className="mb-0 ps-3">
              {list.map((t) => {
                const cur = byName.get(t.name)
                const live = cur ? { status: cur.INJ_STATUS || t.status, return: cur.INJ_RETURN, games_left: gamesLeft(cur) } : t
                return (
                  <li key={t.name}>
                    {t.name} <span className={isOut(live.status) ? 'text-danger' : 'text-warning'}>{live.status}</span>
                    {t.type ? ` (${t.type})` : ''} · {returnText(live)}
                  </li>
                )
              })}
            </ul>
          ) : <span className="text-secondary">takımda başka sakat yok</span>}
        </div>
      ))}
      <div className="small text-secondary mt-1">Kalan maç, ESPN'in tahmini dönüş tarihine kadar takımın oynayacağı maç sayısıdır; güncel durum gösterilir.</div>
    </div>
  )
}

function Impact({ snap }: { snap: Snapshot }) {
  if (!snap.impact?.length) return null
  return (
    <div className="mb-3">
      <h6 className="mb-2">Lig sırası etkisi <small className="text-secondary">(maç başı, önce → sonra)</small></h6>
      <div className="d-md-none">
        {snap.impact.map((t) => {
          const byCat = new Map(t.rows.map((r) => [r.cat, r]))
          return (
            <div key={t.team} className="mb-2">
              <div className="small fw-semibold">{t.team}</div>
              <StatGrid cats={t.rows.map((r) => r.cat)} value={(c) => `${byCat.get(c)!.rankBefore}→${byCat.get(c)!.rankAfter}`}
                highlight={(c) => { const r = byCat.get(c)!; return r.rankAfter < r.rankBefore ? 'text-success' : r.rankAfter > r.rankBefore ? 'text-danger' : '' }} />
            </div>
          )
        })}
      </div>
      <div className="table-responsive d-none d-md-block">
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
        <button className={`btn btn-lg flex-fill ${choice === 'approve' ? 'btn-accent' : 'btn-outline-secondary'}`} onClick={() => { setChoice('approve'); setError('') }}>✅ Onayla</button>
        <button className={`btn btn-lg flex-fill ${choice === 'veto' ? 'btn-danger' : 'btn-outline-danger'}`} onClick={() => { setChoice('veto'); setError('') }}>❌ Veto</button>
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
type Section = 'package' | 'players' | 'injuries'
const SECTIONS: { id: Section; label: string }[] = [
  { id: 'package', label: 'Paket' }, { id: 'players', label: 'Oyuncular' }, { id: 'injuries', label: 'Sakatlık' },
]

/** Üstteki tabela: kim ne veriyor (VS), oy ilerlemesi ve kalan süre. */
function Scoreboard({ poll }: { poll: Poll }) {
  const progress = poll.voter_count ? Math.round((poll.votes_cast / poll.voter_count) * 100) : 0
  const names = (side: Poll['team_a']) => side.gives.map((p) => <div key={p.name} className="fw-semibold">{p.name}</div>)
  return (
    <div className="fp-board p-3 mb-3">
      <div className="d-flex justify-content-between align-items-center small mb-2">
        <span className="text-secondary">Takas oylaması #{poll.id}</span>
        <PollStatusBadge poll={poll} />
      </div>
      <div className="d-grid align-items-center gap-2" style={{ gridTemplateColumns: '1fr auto 1fr' }}>
        <div className="min-w-0">
          <div className="small text-secondary text-truncate">{poll.team_a.team_name} verir</div>
          {names(poll.team_a)}
        </div>
        <div className="fp-display fs-3 opacity-75">VS</div>
        <div className="text-end min-w-0">
          <div className="small text-secondary text-truncate">{poll.team_b.team_name} verir</div>
          {names(poll.team_b)}
        </div>
      </div>
      {poll.status === 'open' && (
        <>
          <div className="mt-3 rounded-pill overflow-hidden" style={{ height: 8, background: 'rgba(255,255,255,.15)' }}>
            <div style={{ width: `${progress}%`, height: '100%', background: 'var(--fp-accent)' }} />
          </div>
          <div className="d-flex justify-content-between small mt-1 opacity-75">
            <span>{poll.votes_cast} / {poll.voter_count} oy · sonuç bitince açılır</span>
            <span>⏱ {timeLeft(poll.closes_at)}</span>
          </div>
        </>
      )}
    </div>
  )
}

/** Oylama: tabela, görünüm seçici, paket karşılaştırması, oyuncular (maç kayıtları), sakatlık, lig sırası, oy / sonuç.
 *  Telefonda bölümler sekmeli (Paket / Oyuncular / Sakatlık), masaüstünde hepsi alt alta. */
export function PollCard({ poll, players, onVote }: {
  poll: Poll; players: Player[]; onVote?: (v: VoteChoice, reason: string) => Promise<void>
}) {
  const [mode, setMode] = useState<SnapMode>('avg')
  const [section, setSection] = useState<Section>('package')
  const snap = poll.snapshot as Snapshot | undefined
  const current = new Map(players.map((p) => [p.PLAYER_ID, p]))
  const show = (s: Section) => `${section === s ? '' : 'd-none'} d-md-block`
  return (
    <div className="fp-card p-3 p-md-4 mb-4">
      <Scoreboard poll={poll} />
      {snap?.sides ? (
        <>
          <div className="d-flex flex-wrap gap-2 align-items-center mb-3">
            {SNAP_MODES.map((m) => (
              <button key={m.id} className={`fp-chip ${mode === m.id ? 'active' : ''}`} aria-pressed={mode === m.id} onClick={() => setMode(m.id)}>{m.label}</button>
            ))}
          </div>
          <div className="fp-segment d-md-none mb-3" role="tablist">
            {SECTIONS.map((x) => (
              <button key={x.id} role="tab" aria-selected={section === x.id} className={section === x.id ? 'active' : ''} onClick={() => setSection(x.id)}>{x.label}</button>
            ))}
          </div>
          <div className={show('package')}>
            <PackageCompare poll={poll} snap={snap} mode={mode} />
            <Impact snap={snap} />
          </div>
          <div className={show('players')}>
            <SideTable title={`${poll.team_a.team_name} verir`} side={snap.sides.a} cats={snap.cats} mode={mode} current={current} />
            <SideTable title={`${poll.team_b.team_name} verir`} side={snap.sides.b} cats={snap.cats} mode={mode} current={current} />
            <div className="small text-secondary mb-3">Oyuncuya dokununca son maçları açılır. İstatistikler oylama açıldığı ana aittir.</div>
          </div>
          <div className={show('injuries')}>
            <Injuries snap={snap} current={current} players={players} />
          </div>
        </>
      ) : null}

      {poll.status === 'open' && (
        <div className="small text-secondary mb-2">
          🔒 Sonuçlar ve kimin ne oy verdiği oylama bitince görünür. Takasın geçmesi için {poll.required_approvals} onay gerekir.
        </div>
      )}
      <VoteBox poll={poll} onVote={onVote} />
      <Results poll={poll} />
    </div>
  )
}
