import { useState } from 'react'

import { usePlayerGames } from '../api/hooks'
import type { Cat, Player, Poll, VetoReason, VoteChoice } from '../api/types'
import { gameValue } from '../lib/games'
import { CAT_LABEL, isOut, isPct, lowerIsBetter, RATIO } from '../lib/stats'
import {
  CAT_FULL, cellText, dayText, injuryShort, injuryType, leagueBars, positionText, rankShift, shortNames, teamInjuries, VETO_REASONS, vetoMissing,
  type LeagueBar, type SnapImpactRow, type SnapInjury, type SnapPlayer, type Snapshot,
} from '../lib/vote'
import { PlayerPhoto } from './PlayerPhoto'
import { VoteWindow } from './VoteWindow'

export type Side = 'a' | 'b'
/** Güncel (açık oylama) ya da kayıttaki (biten oylama) sakatlık */
export type InjuryOf = (p: SnapPlayer) => SnapInjury | null

const lower = (s: string) => s.toLocaleLowerCase('tr-TR')
const injuryTone = (status: string) => (isOut(status) || status === 'Out For Season' ? 'fp-vote-bad' : 'fp-vote-warn')
const returnDay = (i: { status: string; return: string | null }) => (i.return && i.status !== 'Out For Season' ? dayText(i.return) : '')

// ---------- Oyuncu: bütün sezonun maçları ----------
export function PlayerWindow({ p, side, poll, cats, injury, onClose }: {
  p: SnapPlayer; side: Side; poll: Poll; cats: Cat[]; injury: SnapInjury | null; onClose: () => void
}) {
  const q = usePlayerGames(p.id, poll.league_id, true, true)
  // Tüm sezon alınamazsa oylamaya kaydedilen son maçlar
  const games = (q.data?.items ?? (q.error ? p.games : [])).filter((g) => !g.dnp)
  const from = side === 'a' ? poll.team_a : poll.team_b, to = side === 'a' ? poll.team_b : poll.team_a
  const columns = `44px 1fr ${cats.map((c) => (isPct(c) ? '1.45fr' : c === 'PTS' || c === 'REB' ? '1fr' : '0.85fr')).join(' ')}`
  const rec = (g: object) => g as Record<string, number | null | undefined>
  return (
    <VoteWindow title={p.name} onClose={onClose} head={(
      <div className={`fp-vw-player fp-side-${side}`}>
        <span className="fp-vote-ring"><PlayerPhoto id={p.id} name={p.name} size={72} /></span>
        <div>
          <h2>{p.name}</h2>
          <div>{positionText(p.position)}</div>
          <div className="fp-vote-muted">{from.team_name} → {to.team_name}</div>
          {injury && (
            <div className={`fw-semibold ${injuryTone(injury.status)}`}>
              {['Sakat: ' + (lower(injuryType(injury.type)) || 'ayrıntı yok'), lower(injuryShort(injury)), returnDay(injury) && `dönüş ${returnDay(injury)}`].filter(Boolean).join(', ')}
            </div>
          )}
        </div>
      </div>
    )}>
      {q.isLoading ? <div className="fp-vote-muted">Maçlar yükleniyor…</div>
        : !games.length ? <div className="fp-vote-muted">Bu sezon maç kaydı yok.</div> : (
          <div>
            <div className="fp-vote-muted mb-1">{q.error ? `Son ${games.length} maç` : `${games.length} maç`}, yeniden eskiye</div>
            <div className="fp-vg" tabIndex={0} role="table" aria-label={`${p.name}, geçmiş maçlar`}>
              <div className="fp-vg-row fp-vg-head" role="row" style={{ gridTemplateColumns: columns }}>
                <span role="columnheader"><span className="visually-hidden">Maç</span></span><span role="columnheader">MIN</span>
                {cats.map((c) => <span key={c} role="columnheader">{CAT_LABEL[c]}</span>)}
              </div>
              {games.map((g) => (
                <div key={g.date + g.opp} className="fp-vg-row" role="row" style={{ gridTemplateColumns: columns }}>
                  <span role="rowheader" className="text-start"><b>{g.opp}</b><small>{dayText(g.date, true)}</small></span>
                  <span role="cell">{g.MIN ?? 0}</span>
                  {cats.map((c) => {
                    const v = gameValue(g, c), r = RATIO[c]
                    return (
                      <span key={c} role="cell">
                        {v === null ? '-' : isPct(c) ? (v * 100).toFixed(1) : r ? v.toFixed(2) : v}
                        {r && isPct(c) && <small>{rec(g)[r[0]] ?? 0}/{rec(g)[r[1]] ?? 0}</small>}
                      </span>
                    )
                  })}
                </div>
              ))}
            </div>
          </div>
        )}
    </VoteWindow>
  )
}

// ---------- Sakatlık ----------
export function InjuryWindow({ snap, poll, players, injuryOf, onClose }: {
  snap: Snapshot; poll: Poll; players: Player[]; injuryOf: InjuryOf; onClose: () => void
}) {
  const live = poll.status === 'open'
  const traded = [...snap.sides.a, ...snap.sides.b]
  const byId = new Map(players.map((p) => [p.PLAYER_ID, p]))
  const now = live ? teamInjuries(players, traded.map((p) => byId.get(p.id)).filter((p): p is Player => !!p)) : {}
  return (
    <VoteWindow title="Sakatlık bilgisi" onClose={onClose}>
      <div>
        {(['a', 'b'] as const).map((side) => (
          <section key={side} className={`fp-side-${side}`}>
            <h3 className="fp-vote-team">{(side === 'a' ? poll.team_a : poll.team_b).team_name} veriyor</h3>
            {snap.sides[side].map((p) => {
              const inj = injuryOf(p)
              const team = (live ? byId.get(p.id)?.TEAM_ABBREVIATION : null) ?? p.nba_team ?? ''
              const mates = now[team] ?? snap.team_injuries?.[team] ?? []
              return (
                <div key={p.id} className="fp-vi">
                  <div className="fp-vi-line fw-semibold">
                    <span>{p.name}</span>
                    {inj ? <span className={injuryTone(inj.status)}>{injuryShort(inj)}</span> : <span className="fp-vote-good">Sağlıklı</span>}
                  </div>
                  {inj && (inj.type || returnDay(inj)) && (
                    <div className="fp-vote-muted">{[injuryType(inj.type), returnDay(inj) && `tahmini dönüş ${returnDay(inj)}`].filter(Boolean).join(', ')}</div>
                  )}
                  <div className="fp-vote-muted pt-1">{mates.length ? `NBA takımındaki sakatlar (${team})` : `NBA takımında${team ? ` (${team})` : ''} başka sakat yok`}</div>
                  {mates.map((m) => (
                    <div key={m.name} className="fp-vi-line fp-vi-mate">
                      <span>{m.name}{m.type && <span className="fp-vote-muted"> ({lower(injuryType(m.type))})</span>}</span>
                      <span className={injuryTone(m.status)}>{injuryShort(m)}</span>
                    </div>
                  ))}
                </div>
              )
            })}
          </section>
        ))}
        <div className="fp-vi fp-vote-muted">
          {live ? 'Bilgiler günceldir, oylama sürerken değişebilir.' : 'Oylama açıldığı andaki durum.'}
        </div>
      </div>
    </VoteWindow>
  )
}

// ---------- Lig değişimi ----------
function RankCard({ side, team, rows }: { side: Side; team: string; rows: SnapImpactRow[] }) {
  const s = rankShift(rows)
  if (!s) return null
  return (
    <div className={`fp-vl-card fp-side-${side}`}>
      <div className="fp-vote-team fs-6">{team}</div>
      <div className="fp-vl-big fp-display">
        <span className="visually-hidden">Önce {s.before.toFixed(1)}, sonra {s.after.toFixed(1)}</span>
        <span aria-hidden="true">{s.before.toFixed(1)}</span><i aria-hidden="true">→</i><b aria-hidden="true">{s.after.toFixed(1)}</b>
      </div>
      <div className={`fw-semibold ${s.good === null ? 'fp-vote-soft' : s.good ? 'fp-vote-good' : 'fp-vote-bad'}`}>{s.text}</div>
    </div>
  )
}

function BarList({ title, list, cat, sideOf }: { title: string; list: LeagueBar[]; cat: Cat; sideOf: (team: string) => Side | null }) {
  return (
    <div className="min-w-0">
      <div className="fp-vl-sub">{title}</div>
      <ol className="fp-vl-list" aria-label={title}>
        {list.map((t) => {
          const side = sideOf(t.team)
          return (
            <li key={t.team} className={side ? `fp-side-${side} mine` : ''}>
              <span className="fp-vl-bar" aria-hidden="true" style={{ width: `${t.bar}%` }} />
              <span className="fp-vl-rank">{t.rank}</span>
              <span className="fp-vl-name" title={t.team}>{t.team}</span>
              <span>{cellText(t.value, cat, 'avg')}</span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

const arrow = (r: SnapImpactRow | undefined) => (!r || r.rankAfter === r.rankBefore ? '•' : r.rankAfter < r.rankBefore ? '▲' : '▼')

export function LeagueWindow({ snap, poll, onClose }: { snap: Snapshot; poll: Poll; onClose: () => void }) {
  const [advanced, setAdvanced] = useState(false)
  const [cat, setCat] = useState<Cat>(snap.cats[0])
  const league = snap.league ?? []
  const rowsOf = (team: string) => snap.impact.find((t) => t.team === team)?.rows ?? []
  const rows = { a: rowsOf(poll.team_a.team_name), b: rowsOf(poll.team_b.team_name) }
  const sideOf = (team: string): Side | null => (team === poll.team_a.team_name ? 'a' : team === poll.team_b.team_name ? 'b' : null)
  const bars = leagueBars(league, cat)
  return (
    <VoteWindow title="Takastan sonra lig sırası" onClose={onClose}>
      {/* Eski oylamalarda bütün ligin değerleri kayıtlı değil: sadece basit görünüm */}
      {league.length > 0 && (
        <div className="fp-vote-seg fp-vote-seg-in" role="group" aria-label="Görünüm">
          {[false, true].map((v) => (
            <button key={String(v)} type="button" aria-pressed={advanced === v} onClick={() => setAdvanced(v)}><b>{v ? 'Gelişmiş' : 'Basit'}</b></button>
          ))}
        </div>
      )}
      {!advanced ? (
        <>
          <div className="fp-vote-soft">{(rows.a.length || rows.b.length)} kategorideki lig sırasının ortalaması. Küçük olan iyi.</div>
          <RankCard side="a" team={poll.team_a.team_name} rows={rows.a} />
          <RankCard side="b" team={poll.team_b.team_name} rows={rows.b} />
        </>
      ) : (
        <div>
          <div className="fp-vl-cats" style={{ gridTemplateColumns: `repeat(${Math.min(snap.cats.length, 9)}, minmax(0, 1fr))` }}>
            {snap.cats.map((c) => (
              <button key={c} type="button" aria-pressed={c === cat} aria-label={CAT_FULL[c]} onClick={() => setCat(c)}>
                {CAT_LABEL[c]}
                <span aria-hidden="true">
                  <span className="fp-side-a">{arrow(rows.a.find((r) => r.cat === c))}</span><span className="fp-side-b">{arrow(rows.b.find((r) => r.cat === c))}</span>
                </span>
              </button>
            ))}
          </div>
          <h3 className="fp-vl-title">{CAT_FULL[cat]}{lowerIsBetter(cat) && ' (az iyi)'}</h3>
          <div className="fp-vl-two">
            <BarList title="Şimdi" list={bars.now} cat={cat} sideOf={sideOf} />
            <BarList title="Takastan sonra" list={bars.after} cat={cat} sideOf={sideOf} />
          </div>
        </div>
      )}
    </VoteWindow>
  )
}

// ---------- Kısaltmalar ----------
export function AbbrWindow({ cats, onClose }: { cats: Cat[]; onClose: () => void }) {
  return (
    <VoteWindow title="Kısaltmalar" onClose={onClose}>
      <dl className="fp-vabbr">
        {cats.map((c) => <div key={c}><dt>{CAT_LABEL[c]}</dt><dd>{CAT_FULL[c]}{lowerIsBetter(c) && ' (az olan iyi)'}</dd></div>)}
        <div><dt>MIN</dt><dd>Oynadığı dakika</dd></div>
      </dl>
    </VoteWindow>
  )
}

// ---------- Oy gönderme ----------
export type SendVote = (v: VoteChoice, veto: VetoReason | null, note: string) => Promise<void>

export function CastWindow({ choice, poll, snap, onSend, onClose }: {
  choice: VoteChoice; poll: Poll; snap: Snapshot | undefined; onSend: SendVote; onClose: () => void
}) {
  const [veto, setVeto] = useState<VetoReason | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const yes = choice === 'approve'
  const missing = yes ? null : vetoMissing(veto, note)
  const names = (side: Side) => shortNames(snap?.sides ? snap.sides[side].map((p) => p.name) : poll[`team_${side}`].gives.map((p) => p.name)).join(', ')

  const send = async () => {
    setBusy(true); setError('')
    try { await onSend(choice, veto, note) } catch (e) { setError(e instanceof Error ? e.message : String(e)); setBusy(false) }
  }
  return (
    <VoteWindow title={yes ? 'Takası onaylıyorsun' : 'Neden veto ediyorsun?'} onClose={onClose}>
      {!yes && (
        <>
          <div className="fp-vote-soft">Bir taraf fazla mı kazanıyor?</div>
          <div className="fp-vr-sides">
            {(['a', 'b'] as const).map((side) => (
              <button key={side} type="button" className={`fp-vr fp-side-${side}`} aria-pressed={veto === `side_${side}`} onClick={() => setVeto(`side_${side}`)}>
                <span className="fp-vote-team">{poll[`team_${side}`].team_name}</span>
                <b>fazla kazanıyor</b>
                <small>{names(side === 'a' ? 'b' : 'a')} alıyor</small>
              </button>
            ))}
          </div>
          <div className="fp-vote-soft">Ya da başka bir sebep</div>
          <div className="d-flex flex-column gap-2">
            {VETO_REASONS.map((r) => (
              <button key={r.id} type="button" className="fp-vr fp-vr-row" aria-pressed={veto === r.id} onClick={() => setVeto(r.id)}>
                <i aria-hidden="true" /><span><b>{r.label}</b><small>{r.hint}</small></span>
              </button>
            ))}
          </div>
          <label className="fp-vote-muted">
            {veto === 'other' ? 'Sebebin' : 'Açıklama (isteğe bağlı)'}
            <input type="text" className="form-control mt-1" maxLength={280} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        </>
      )}
      <div className="fp-vote-soft">
        Oyunu sonradan değiştiremezsin.{!yes && ' Sebebin, oylama bitince herkese görünür.'}
      </div>
      {error && <div className="fp-vote-bad" role="alert">{error}</div>}
      <div className="d-flex gap-2">
        <button type="button" className="fp-vote-btn fp-vote-btn-plain" onClick={onClose}>Geri</button>
        <button type="button" className={`fp-vote-btn flex-fill ${yes ? 'fp-vote-btn-yes' : 'fp-vote-btn-red'}`} disabled={busy || !!missing} onClick={send}>
          {busy ? 'Gönderiliyor…' : missing ?? (yes ? 'Onay oyunu gönder' : 'Veto oyunu gönder')}
        </button>
      </div>
    </VoteWindow>
  )
}
