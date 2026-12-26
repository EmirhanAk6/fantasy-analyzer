import { useEffect, useMemo, useState, type CSSProperties } from 'react'

import type { Cat, Player, Poll, VoteChoice } from '../api/types'
import { pollCard } from '../lib/shareCard'
import { CAT_LABEL, isOut, isPct } from '../lib/stats'
import {
  cellText, injuryShort, liveInjury, packageCompare, shortNames, SNAP_MODES, snapRatioSub, snapVal, timeLeft, turnoutText, vetoText,
  type SnapMode, type SnapPlayer, type Snapshot,
} from '../lib/vote'
import { PlayerPhoto } from './PlayerPhoto'
import { AbbrWindow, CastWindow, InjuryWindow, LeagueWindow, PlayerWindow, type InjuryOf, type SendVote, type Side } from './PollWindows'
import { ShareButton } from './ShareButton'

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

const TITLE: Record<Poll['status'], string> = {
  open: 'Bu takas geçsin mi?', passed: 'Takas geçti', rejected: 'Takas reddedildi', cancelled: 'Oylama iptal edildi',
}

/** Üç tablonun ortak sütunları: aynı kategori alt alta gelsin. */
const colStyle = (cats: Cat[]) => ({
  '--fp-vote-cats': cats.map((c) => (isPct(c) ? '2fr' : c === 'PTS' ? '1.2fr' : c === 'REB' || c === 'AST' ? '1.1fr' : '0.92fr')).join(' '),
}) as CSSProperties

function Head({ cats }: { cats: Cat[] }) {
  return (
    <div className="fp-vt-row fp-vt-head" role="row">
      <span role="columnheader"><span className="visually-hidden">Ad</span></span>
      {cats.map((c) => <span key={c} role="columnheader">{CAT_LABEL[c]}</span>)}
    </div>
  )
}

function Cell({ value, sub, win }: { value: string; sub: string | null; win?: boolean }) {
  return <span role="cell" className={win === undefined ? '' : win ? 'win' : 'lose'}>{value}{sub && <small>{sub}</small>}</span>
}

/** İsabet/deneme sadece ortalamada; toplamlarda yüzde yeter. */
const subOf = (players: SnapPlayer[], c: Cat, mode: SnapMode) => (mode === 'avg' ? snapRatioSub(players, c, mode) : null)

/** Bir takımın verdiği oyuncular; satıra dokununca oyuncu penceresi. */
function GivesTable({ side, poll, players, cats, mode, injuryOf, onOpen }: {
  side: Side; poll: Poll; players: SnapPlayer[]; cats: Cat[]; mode: SnapMode; injuryOf: InjuryOf; onOpen: (p: SnapPlayer) => void
}) {
  const giver = side === 'a' ? poll.team_a : poll.team_b, taker = side === 'a' ? poll.team_b : poll.team_a
  const names = shortNames(players.map((p) => p.name))
  return (
    <section className={`fp-side-${side}`}>
      <div className="fp-vt-title"><h2 className="fp-vote-team">{giver.team_name} veriyor</h2><span>{taker.team_name} alıyor</span></div>
      <div role="table" aria-label={`${giver.team_name} veriyor`}>
        <Head cats={cats} />
        {players.map((p, i) => {
          const inj = injuryOf(p)
          const out = inj && (isOut(inj.status) || inj.status === 'Out For Season')
          return (
            <div key={p.id} className="fp-vt-row fp-vt-player" role="row" onClick={() => onOpen(p)}>
              <span role="rowheader">
                <button type="button" aria-label={`${p.name}, geçmiş maçları aç`} onClick={(e) => { e.stopPropagation(); onOpen(p) }}>
                  <span className="fp-vote-ring"><PlayerPhoto id={p.id} name={p.name} size={26} /></span>
                  <span className="fp-vt-name">
                    {names[i]}
                    {inj && <small className={out ? 'fp-vote-bad' : 'fp-vote-warn'}>{inj.status === 'Out For Season' ? 'Sezonu kapattı' : `Sakat, ${injuryShort(inj).toLocaleLowerCase('tr-TR')}`}</small>}
                  </span>
                </button>
              </span>
              {cats.map((c) => <Cell key={c} value={cellText(snapVal(p, c, mode), c, mode)} sub={subOf([p], c, mode)} />)}
              <span className="fp-vt-arrow" aria-hidden="true">›</span>
            </div>
          )
        })}
      </div>
    </section>
  )
}

/** Takasın genel durumu: iki tarafın verdiklerinin toplamı alt alta, iyi olan kalın (TOV'da az olan). */
function TotalsTable({ poll, snap, mode }: { poll: Poll; snap: Snapshot; mode: SnapMode }) {
  const rows = packageCompare(snap.sides.a, snap.sides.b, snap.cats, mode)
  return (
    <section>
      <div className="fp-vt-title"><h2 className="fs-6 fw-bold">Takasın genel durumu</h2><span>verilenlerin toplamı</span></div>
      <div role="table" aria-label="Takasın genel durumu">
        <Head cats={snap.cats} />
        {(['a', 'b'] as const).map((side) => (
          <div key={side} className={`fp-vt-row fp-vt-total fp-side-${side}`} role="row">
            <span role="rowheader" className="fp-vote-team">{poll[`team_${side}`].team_name}</span>
            {rows.map((r) => (
              <Cell key={r.cat} value={cellText(r[side], r.cat, mode)} sub={subOf(snap.sides[side], r.cat, mode)} win={r.winner === null || r.winner === side} />
            ))}
          </div>
        ))}
      </div>
    </section>
  )
}

function Results({ poll }: { poll: Poll }) {
  if (poll.status === 'open' || poll.status === 'cancelled' || !poll.votes) return null
  return (
    <section>
      <div className="fw-bold">{poll.approvals} onay, {poll.vetoes} veto</div>
      <div className="fp-vote-muted mb-2">{poll.votes_cast} oy kullanıldı, geçmesi için {poll.required_approvals} onay gerekiyordu.</div>
      <ul className="fp-vote-results">
        {poll.votes.map((v) => {
          const why = v.vote === 'veto' ? vetoText(poll, v.veto_reason, v.reason) : v.reason ? `“${v.reason}”` : ''
          return (
            <li key={v.team_key}>
              <span>
                <b>{v.team_name}</b>{v.display_name && <span className="fp-vote-muted"> ({v.display_name})</span>}
                {why && <small>{why}</small>}
                {v.same_network && (
                  <small className="fp-vote-warn" title="Aynı evde ya da aynı mobil operatörde olmak da buna yol açabilir.">Başka bir takımın oyuyla aynı ağdan geldi</small>
                )}
              </span>
              <span className={v.vote === 'approve' ? 'fp-vote-good fw-semibold' : v.vote === 'veto' ? 'fp-vote-bad fw-semibold' : 'fp-vote-muted'}>
                {v.vote === 'approve' ? 'Onay' : v.vote === 'veto' ? 'Veto' : 'Oy vermedi'}
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** Altta sabit oy çubuğu: iki düğme (ya da verilen oy), katılım ve kalan süre. */
function VoteBar({ poll, onPick }: { poll: Poll; onPick?: (v: VoteChoice) => void }) {
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t) }, [])
  const left = timeLeft(poll.closes_at)
  const mine = poll.my_vote
  const why = mine?.vote === 'veto' ? vetoText(poll, mine.veto_reason, mine.reason) : ''
  return (
    <div className="fp-vote-bar">
      {mine ? (
        <div>
          <div className="fw-semibold">{mine.vote === 'approve' ? 'Onay' : 'Veto'} oyun kaydedildi.</div>
          {why && <div className="small">Sebep: {why}</div>}
          <div className="fp-vote-muted">Sonuç, herkes oy verince ya da süre dolunca burada açılır.</div>
        </div>
      ) : poll.is_party ? <div>Takasın tarafı olduğun için bu oylamada oy veremezsin.</div>
        : poll.can_vote && onPick && (
          <div className="d-flex gap-2">
            <button type="button" className="fp-vote-btn fp-vote-btn-yes flex-fill" onClick={() => onPick('approve')}>Onayla</button>
            <button type="button" className="fp-vote-btn fp-vote-btn-no flex-fill" onClick={() => onPick('veto')}>Veto et</button>
          </div>
        )}
      <div className="fp-vote-foot"><span>{turnoutText(poll.votes_cast, poll.voter_count)}</span><b>{left === 'süre doldu' ? 'Süre doldu' : `${left} kaldı`}</b></div>
    </div>
  )
}

type Open = { kind: 'injury' | 'league' | 'abbr' } | { kind: 'player'; p: SnapPlayer; side: Side } | { kind: 'cast'; choice: VoteChoice }

/** Oylama sayfası: iki tarafın verdikleri ve toplamları tek sayfada; ayrıntılar (sakatlık, lig, maçlar) isteyince pencerede. */
export function PollCard({ poll, players, onVote, leagueName }: {
  leagueName: string; poll: Poll; players: Player[]; onVote?: SendVote
}) {
  const [mode, setMode] = useState<SnapMode>('avg')
  const [open, setOpen] = useState<Open | null>(null)
  const raw = poll.snapshot as Snapshot | undefined
  const snap = raw?.sides ? raw : undefined
  const current = useMemo(() => new Map(players.map((p) => [p.PLAYER_ID, p])), [players])
  const card = pollCard(leagueName, poll)
  // Açık oylamada güncel sakatlık, bitende açılıştaki kayıt
  const injuryOf: InjuryOf = (p) => (poll.status === 'open' ? liveInjury(p, current.get(p.id)) : p.injury)
  const injured = snap ? [...snap.sides.a, ...snap.sides.b].filter(injuryOf).length : 0
  const close = () => setOpen(null)

  return (
    <article className="fp-vote" style={snap && colStyle(snap.cats)}>
      <div className="fp-vote-body">
        <h1>{TITLE[poll.status]}</h1>
        <Results poll={poll} />
        {card && <ShareButton model={card} />}
        {snap ? (
          <>
            <div className="d-flex gap-2">
              <button type="button" className="fp-vote-top" onClick={() => setOpen({ kind: 'injury' })}>
                Sakatlık {injured > 0 && <span className="fp-vote-bad">{injured}</span>}
              </button>
              {snap.impact?.length > 0 && <button type="button" className="fp-vote-top" onClick={() => setOpen({ kind: 'league' })}>Lig değişimi</button>}
            </div>
            <div className="fp-vote-seg" role="group" aria-label="İstatistik görünümü">
              {SNAP_MODES.map((m) => (
                <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => setMode(m.id)}><b>{m.label[0]}</b> {m.label[1]}</button>
              ))}
            </div>
            <GivesTable side="a" poll={poll} players={snap.sides.a} cats={snap.cats} mode={mode} injuryOf={injuryOf} onOpen={(p) => setOpen({ kind: 'player', p, side: 'a' })} />
            <TotalsTable poll={poll} snap={snap} mode={mode} />
            <GivesTable side="b" poll={poll} players={snap.sides.b} cats={snap.cats} mode={mode} injuryOf={injuryOf} onOpen={(p) => setOpen({ kind: 'player', p, side: 'b' })} />
            <button type="button" className="fp-vote-link fp-vote-abbr" onClick={() => setOpen({ kind: 'abbr' })}>Kısaltmalar</button>
          </>
        ) : (
          // Anlık görüntüsü olmayan oylama: sadece kim ne veriyor
          (['a', 'b'] as const).map((side) => (
            <section key={side} className={`fp-side-${side}`}>
              <h2 className="fp-vote-team">{poll[`team_${side}`].team_name} veriyor</h2>
              {poll[`team_${side}`].gives.map((p) => <div key={p.name}>{p.name}</div>)}
            </section>
          ))
        )}
      </div>
      {poll.status === 'open' && <VoteBar poll={poll} onPick={onVote && ((choice) => setOpen({ kind: 'cast', choice }))} />}

      {open?.kind === 'cast' && onVote && (
        <CastWindow choice={open.choice} poll={poll} snap={snap} onClose={close} onSend={async (v, veto, note) => { await onVote(v, veto, note); close() }} />
      )}
      {snap && open?.kind === 'injury' && <InjuryWindow snap={snap} poll={poll} players={players} injuryOf={injuryOf} onClose={close} />}
      {snap && open?.kind === 'league' && <LeagueWindow snap={snap} poll={poll} onClose={close} />}
      {snap && open?.kind === 'abbr' && <AbbrWindow cats={snap.cats} onClose={close} />}
      {snap && open?.kind === 'player' && (
        <PlayerWindow p={open.p} side={open.side} poll={poll} cats={snap.cats} injury={injuryOf(open.p)} onClose={close} />
      )}
    </article>
  )
}
