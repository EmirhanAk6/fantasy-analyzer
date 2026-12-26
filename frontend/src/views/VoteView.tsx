import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { ApiError } from '../api/client'
import { castVote, usePoll, useVoterMe } from '../api/hooks'
import type { Player, Poll } from '../api/types'
import { Alert } from '../components/Badges'
import { PollCard, PollStatusBadge } from '../components/PollCard'
import type { SendVote } from '../components/PollWindows'
import { readStorage, writeStorage } from '../lib/storage'

/** Seçili oylama: ayrıntı (anlık görüntü) ayrıca yüklenir; oy verilince liste ve ayrıntı yenilenir. */
function PollItem({ id, token, players, leagueName }: { id: number; token: string; players: Player[]; leagueName: string }) {
  const detail = usePoll(id, token)
  const qc = useQueryClient()
  const onVote: SendVote = async (v, veto, note) => {
    const poll = await castVote(id, token, v, veto, note)
    qc.setQueryData(['poll', id, token], poll)
    qc.invalidateQueries({ queryKey: ['voterMe', token] })
  }
  if (detail.error && !detail.data) return <Alert>{detail.error.message}</Alert>
  if (!detail.data) return <div className="text-secondary mb-3">Oylama yükleniyor…</div>
  return <PollCard leagueName={leagueName} poll={detail.data} players={players} onVote={onVote} />
}

/** Kişisel linkle açılan oylama sayfası: açık oylama (birden çoksa seçici), altında biten oylamalar. */
export function VoteView({ token, setToken, leagueId, players, leagueName }: {
  leagueName: string
  token: string | null; setToken: (t: string | null) => void; leagueId: string; players: Player[]
}) {
  const me = useVoterMe(token)
  const [picked, setPicked] = useState<number | null>(null)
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
  // Seçilen yoksa oyu beklenen, o da yoksa ilk açık oylama. Son oyu veren kişi sonucu aynı yerde görsün diye seçim biten oylamada da kalır.
  const shown = data.polls.find((p) => p.id === picked) ?? open.find((p) => p.can_vote) ?? open[0]
  const pick = (id: number | null) => { setPicked(id); window.scrollTo({ top: 0 }) }
  const names = (p: Poll) => `${p.team_a.team_name} ⇄ ${p.team_b.team_name}`
  return (
    <div className="fp-vote-page">
      {shown && shown.status !== 'open' && <button type="button" className="fp-vote-link mb-1" onClick={() => pick(null)}>‹ Oylamalara dön</button>}
      {open.length > 1 && shown?.status === 'open' && (
        <div className="d-flex flex-wrap gap-2 mb-3" role="group" aria-label="Açık oylamalar">
          {open.map((p) => (
            <button key={p.id} type="button" className={`fp-chip ${p.id === shown.id ? 'active' : ''}`} aria-pressed={p.id === shown.id} onClick={() => pick(p.id)}>
              {names(p)}{p.can_vote ? '' : ' ✓'}
            </button>
          ))}
        </div>
      )}
      {shown ? (
        <PollItem key={shown.id} id={shown.id} leagueName={leagueName} token={token} players={players} />
      ) : (
        <>
          <h1 className="mb-0 fs-2">Merhaba {data.display_name}</h1>
          <p className="text-secondary">Şu an açık oylama yok. Yeni oylama açılınca burada görünür.</p>
        </>
      )}

      {closed.length > 0 && (!shown || shown.status === 'open') && (
        <>
          <h2 className="fs-5 mt-4">Biten oylamalar</h2>
          <div className="list-group mb-3">
            {closed.map((p) => (
              <button key={p.id} type="button" onClick={() => pick(p.id)}
                className="list-group-item list-group-item-action d-flex flex-wrap justify-content-between align-items-center gap-2">
                <span>{names(p)}</span>
                <span className="d-flex align-items-center gap-2 small">
                  {p.approvals !== null && <>{p.approvals} onay, {p.vetoes} veto</>}
                  <PollStatusBadge poll={p} />
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
