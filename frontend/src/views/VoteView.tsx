import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { ApiError } from '../api/client'
import { castVote, usePoll, useVoterMe } from '../api/hooks'
import type { Player, Poll, VoteChoice } from '../api/types'
import { Alert } from '../components/Badges'
import { TelegramCard } from '../components/TelegramCard'
import { PollCard, PollStatusBadge } from '../components/PollCard'
import { readStorage, writeStorage } from '../lib/storage'
import { timeLeft } from '../lib/vote'

/** Tek oylama: ayrıntı (anlık görüntü) ayrıca yüklenir; oy verilince liste ve ayrıntı yenilenir. */
function PollItem({ summary, token, players, defaultOpen, leagueName }: { leagueName: string; summary: Poll; token: string; players: Player[]; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  const detail = usePoll(open ? summary.id : null, token)
  const qc = useQueryClient()
  const onVote = async (v: VoteChoice, reason: string) => {
    const poll = await castVote(summary.id, token, v, reason)
    qc.setQueryData(['poll', summary.id, token], poll)
    qc.invalidateQueries({ queryKey: ['voterMe', token] })
  }
  if (!open) {
    return (
      <button className="list-group-item list-group-item-action d-flex flex-wrap justify-content-between align-items-center gap-2" onClick={() => setOpen(true)}>
        <span><strong>#{summary.id}</strong> {summary.team_a.team_name} ⇄ {summary.team_b.team_name}</span>
        <span className="d-flex align-items-center gap-2 small">
          {summary.status === 'open' ? <>{summary.votes_cast}/{summary.voter_count} oy · ⏱ {timeLeft(summary.closes_at)}</>
            : summary.approvals !== null ? <>{summary.approvals} onay · {summary.vetoes} veto</> : null}
          <PollStatusBadge poll={summary} />
        </span>
      </button>
    )
  }
  if (detail.error) return <Alert>{detail.error.message}</Alert>
  if (!detail.data) return <div className="text-secondary mb-3">Oylama yükleniyor…</div>
  return <PollCard leagueName={leagueName} poll={detail.data} players={players} onVote={onVote} />
}

/** Kişisel linkle açılan oylama sayfası: "Merhaba Ahmet · Takım", açık oylamalar ve geçmiş sonuçlar. */
export function VoteView({ token, setToken, leagueId, players, leagueName }: {
  leagueName: string
  token: string | null; setToken: (t: string | null) => void; leagueId: string; players: Player[]
}) {
  const me = useVoterMe(token)
  const previous = readStorage<string | null>('fp.voteTokenPrev', null)
  if (!token) {
    return (
      <Alert kind="info">
        Takas oylamasına katılmak için lig yöneticisinin sana gönderdiği <strong>kişisel linki</strong> aç.
        Link sadece sana aittir; açtığında bu tarayıcı seni hatırlar.
      </Alert>
    )
  }
  if (me.isLoading) return <div className="text-secondary">Yükleniyor…</div>
  if (me.error) {
    // Bu cihaz başka takıma bağlıysa ve önceden kendi linki açılmışsa ona dönülebilir
    const canRestore = me.error instanceof ApiError && me.error.status === 403 && previous && previous !== token
    return (
      <Alert>
        {me.error.message}
        {canRestore && (
          <div className="mt-2">
            <button className="btn btn-sm btn-dark" onClick={() => { writeStorage('fp.voteTokenPrev', null); setToken(previous) }}>
              Kendi linkime dön
            </button>
          </div>
        )}
      </Alert>
    )
  }
  const data = me.data!
  if (data.league_id !== leagueId) {
    return <Alert kind="info">Bu link başka bir ligin oylamaları için (lig {data.league_id}).</Alert>
  }
  const open = data.polls.filter((p) => p.status === 'open')
  const closed = data.polls.filter((p) => p.status !== 'open')
  const waiting = open.filter((p) => p.can_vote).length
  return (
    <div style={{ maxWidth: 1100 }}>
      <h1 className="mb-0 fs-2">Merhaba {data.display_name} 👋</h1>
      <p className="text-secondary">
        {data.team_name} · {waiting ? `${waiting} oylama oyunu bekliyor.` : open.length ? 'Açık oylamalarda oyunu verdin.' : 'Şu an açık oylama yok.'}
      </p>

      <TelegramCard token={token} />

      {open.map((p) => <PollItem leagueName={leagueName} key={p.id} summary={p} token={token} players={players} defaultOpen />)}

      {closed.length > 0 && (
        <>
          <h5 className="mt-4">Biten oylamalar</h5>
          <div className="list-group mb-3">
            {closed.map((p) => <PollItem leagueName={leagueName} key={p.id} summary={p} token={token} players={players} defaultOpen={false} />)}
          </div>
        </>
      )}
    </div>
  )
}
