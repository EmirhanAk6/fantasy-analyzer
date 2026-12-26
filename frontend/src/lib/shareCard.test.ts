import { describe, expect, it } from 'vitest'

import type { Cat, Player, Poll } from '../api/types'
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
  const p = (name: string, PTS: number, TOV: number) => ({ PLAYER_NAME: name, PTS, TOV }) as unknown as Player
  const base = { league: 'Lig', receiverA: 'Ben', destOf: () => 'Rakip', counts: () => true, mode: 'avg' as const, modeText: 'maç başı', cats: ['PTS', 'TOV'] as Cat[] }
  it('takas kartında tüm oyuncuların adı yazar, sayılmayanın değeri toplama girmez', () => {
    const m = tradeCard({ ...base, fromA: [p('X', 20, 3), p('Sakat', 30, 4)], fromB: [p('Y', 10, 1), p('Z', 5, 1)], counts: (x) => x.PLAYER_NAME !== 'Sakat' })
    expect(m.a).toEqual({ team: 'Ben', players: ['X', 'Sakat (sayılmıyor)'] })
    expect(m.b).toEqual({ team: 'Rakip', players: ['Y', 'Z'] })
    expect([m.rows[0].a, m.rows[0].b]).toEqual(['20.0', '15.0'])
  })
  it('verilenler farklı takımlara gidiyorsa hedef takım yazar', () => {
    const m = tradeCard({ ...base, fromA: [p('X', 20, 3)], fromB: [p('Y', 10, 1), p('Z', 5, 1)], destOf: (x) => (x.PLAYER_NAME === 'Y' ? 'T1' : 'T2') })
    expect(m.b).toEqual({ team: 'T1 + T2', players: ['Y → T1', 'Z → T2'] })
  })
  it('takas kartı kategorilerde önde olan paketi işaretler', () => {
    const m = tradeCard({ ...base, fromA: [p('X', 20, 3)], fromB: [p('Y', 10, 1)] })
    expect(m.rows.map((r) => [r.label, r.winner])).toEqual([['PTS', 'a'], ['TOV', 'b']])
  })
})
