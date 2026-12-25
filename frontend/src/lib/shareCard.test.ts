import { describe, expect, it } from 'vitest'

import type { Player, Poll } from '../api/types'
import { pollCard, tradeCard } from './shareCard'

const poll = (over: Partial<Poll>): Poll => ({
  id: 1, league_id: '1', status: 'passed', required_approvals: 4, approval_rule: [], opens_at: '', closes_at: '', closed_at: '', voter_count: 10,
  votes_cast: 9, my_vote: null, can_vote: false, is_party: false, approvals: 6, vetoes: 3, votes: [],
  team_a: { team_key: '1', team_name: 'A', gives: [{ id: 1, name: 'X' }] }, team_b: { team_key: '2', team_name: 'B', gives: [{ id: 2, name: 'Y' }] }, ...over,
})

describe('paylaşım kartı', () => {
  it('açık ya da iptal oylamanın kartı yok', () => {
    expect(pollCard('Lig', poll({ status: 'open', approvals: null, vetoes: null }))).toBeNull()
    expect(pollCard('Lig', poll({ status: 'cancelled' }))).toBeNull()
  })
  it('sonuç: sadece sayılar; anlık görüntü yoksa kategorisiz', () => {
    const m = pollCard('Lig', poll({}))!
    expect(m.result).toEqual({ text: 'GEÇTİ', detail: '6 onay, 3 veto', good: true })
    expect([m.a.players, m.b.players, m.rows]).toEqual([['X'], ['Y'], []])
  })
  it('takas kartı kategorilerde önde olan paketi işaretler', () => {
    const p = (name: string, PTS: number, TOV: number) => ({ PLAYER_NAME: name, PTS, TOV }) as unknown as Player
    const m = tradeCard('Lig', 'A', 'B', [p('X', 20, 3)], [p('Y', 10, 1)], 'avg', 'maç başı', ['PTS', 'TOV'])
    expect(m.rows.map((r) => [r.label, r.winner])).toEqual([['PTS', 'a'], ['TOV', 'b']])
  })
})
