import { useState } from 'react'

import { apiGet } from '../api/client'
import { adminHeaders, createPoll, useConfig } from '../api/hooks'
import type { GameLog, Manager, Player, PlayerGames, Poll } from '../api/types'
import { readStorage } from '../lib/storage'
import { FREE_AGENT, giveTarget, tradeImpact } from '../lib/stats'
import { ADMIN_HASH, buildSnapshot, pollAnnouncement } from '../lib/vote'
import { useAppState } from '../state'

/** Takas Analizörü: yönetici takası oylamaya açar (sadece oylama açık ligde ve yönetici anahtarı girilmişse görünür). */
export function OpenPollButton({ players, teamA, teamB, gaveA, gaveB }: {
  players: Player[]; teamA: string; teamB: string; gaveA: Player[]; gaveB: Player[]
}) {
  const { leagueId, cats, inclusion, giveTo } = useAppState()
  const config = useConfig()
  const adminKey = readStorage('fp.adminKey', '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [created, setCreated] = useState<Poll | null>(null)
  if (!adminKey || !config.data?.vote_league_ids?.includes(leagueId)) return null

  // Oylama iki takım arasındaki takas içindir: oyuncular kendi takımlarından, karşı tarafa gider
  const problem = !teamA || !teamB || teamA === FREE_AGENT || teamB === FREE_AGENT ? 'İki tarafta da ligden bir takım seç.'
    : teamA === teamB ? 'İki taraf aynı takım olamaz.'
    : !gaveA.length || !gaveB.length ? 'İki taraf da en az bir oyuncu vermeli.'
    : gaveA.some((p) => p.FANTASY_TEAM !== teamA) || gaveB.some((p) => p.FANTASY_TEAM !== teamB) ? 'Oyuncular seçili takımların kadrosundan olmalı.'
    : gaveB.some((p) => giveTarget(p.PLAYER_ID, teamA, giveTo) !== teamA) ? 'Oyuncular sadece karşı takıma gitmeli (üçüncü takım yok).'
    : ''

  const open = async () => {
    setBusy(true); setError('')
    try {
      const { items } = await apiGet<{ items: Manager[] }>('/admin/managers', { league_id: leagueId }, adminHeaders(adminKey))
      const key = (name: string) => items.find((m) => m.team_name === name)?.team_key
      const ka = key(teamA), kb = key(teamB)
      if (!ka || !kb) throw new Error('Takımlar oylama listesinde bulunamadı. Kadrolar güncel mi?')
      const games: Record<number, GameLog[]> = {}
      await Promise.all([...gaveA, ...gaveB].map(async (p) => {
        try {
          games[p.PLAYER_ID] = (await apiGet<PlayerGames>(`/players/${p.PLAYER_ID}/games`, { league_id: leagueId })).items
        } catch { games[p.PLAYER_ID] = [] }  // maç kaydı yoksa oylama yine açılır
      }))
      const impact = tradeImpact(players, gaveA.map((p) => p.PLAYER_ID), gaveB.map((p) => p.PLAYER_ID), teamB, teamA, [], 'avg', giveTo, cats, inclusion)
        .filter((t) => t.team === teamA || t.team === teamB)
      const snapshot = buildSnapshot(gaveA, gaveB, players, games, cats, impact)
      const poll = await createPoll(adminKey, {
        league_id: leagueId, team_a: ka, team_b: kb,
        players_a: gaveA.map((p) => ({ id: p.PLAYER_ID, name: p.PLAYER_NAME })),
        players_b: gaveB.map((p) => ({ id: p.PLAYER_ID, name: p.PLAYER_NAME })),
        snapshot,
      })
      setCreated(poll)
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }

  if (created) {
    const text = pollAnnouncement(created.team_a.team_name, created.team_b.team_name, new Date(created.closes_at))
    return (
      <div className="alert alert-success mt-3 mb-0">
        🗳️ <strong>Oylama #{created.id} açıldı</strong> ({created.voter_count} seçmen, 24 saat). Lig sohbetine duyuru:
        <div className="d-flex gap-2 align-items-start mt-2">
          <textarea className="form-control form-control-sm" rows={2} readOnly value={text} />
          <button className="btn btn-sm btn-dark" onClick={() => navigator.clipboard?.writeText(text)}>Kopyala</button>
        </div>
        <a className="small" href={`#${ADMIN_HASH}`}>Oylama yönetimine git</a>
      </div>
    )
  }
  return (
    <div className="text-center mt-3">
      <button className="btn btn-outline-warning" disabled={busy || !!problem} onClick={open} title={problem || 'Takası 24 saatlik lig oylamasına aç'}>
        {busy ? 'Açılıyor…' : '🗳️ Oylamaya aç'}
      </button>
      {problem && <div className="small text-secondary mt-1">{problem}</div>}
      {error && <div className="small text-danger mt-1">{error}</div>}
    </div>
  )
}
