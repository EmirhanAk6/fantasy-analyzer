import { useState } from 'react'

import { apiGet } from '../api/client'
import { adminHeaders, createPoll, useConfig } from '../api/hooks'
import type { GameLog, Manager, Player, PlayerGames, Poll } from '../api/types'
import { readStorage } from '../lib/storage'
import { FREE_AGENT, giveTarget, leagueShift, tradeImpact } from '../lib/stats'
import {
  ADMIN_HASH, buildSnapshot, DURATION_MAX_HOURS, DURATION_MIN_HOURS, DURATION_PRESETS, durationError, durationText, pollAnnouncement,
} from '../lib/vote'
import { useAppState } from '../state'

/** Takas Analizi sayfası: yönetici takası oylamaya açar (sadece oylama açık ligde ve yönetici anahtarı girilmişse görünür). */
export function OpenPollButton({ players, teamA, teamB, gaveA, gaveB }: {
  players: Player[]; teamA: string; teamB: string; gaveA: Player[]; gaveB: Player[]
}) {
  const { leagueId, cats, inclusion, giveTo } = useAppState()
  const config = useConfig()
  const adminKey = readStorage('fp.adminKey', '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [created, setCreated] = useState<Poll | null>(null)
  const [hours, setHours] = useState(24)
  if (!adminKey || !config.data?.vote_league_ids?.includes(leagueId)) return null

  // Oylama iki takım arasındaki takas içindir: oyuncular kendi takımlarından, karşı tarafa gider
  const problem = !teamA || !teamB || teamA === FREE_AGENT || teamB === FREE_AGENT ? 'İki tarafta da ligden bir takım seç.'
    : teamA === teamB ? 'İki taraf aynı takım olamaz.'
    : !gaveA.length || !gaveB.length ? 'İki taraf da en az bir oyuncu vermeli.'
    : gaveA.some((p) => p.FANTASY_TEAM !== teamA) || gaveB.some((p) => p.FANTASY_TEAM !== teamB) ? 'Oyuncular seçili takımların kadrosundan olmalı.'
    : gaveB.some((p) => giveTarget(p.PLAYER_ID, teamA, giveTo) !== teamA) ? 'Oyuncular sadece karşı takıma gitmeli (üçüncü takım yok).'
    : durationError(hours)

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
      const idsA = gaveA.map((p) => p.PLAYER_ID), idsB = gaveB.map((p) => p.PLAYER_ID)
      const impact = tradeImpact(players, idsA, idsB, teamB, teamA, [], 'avg', giveTo, cats, inclusion)
        .filter((t) => t.team === teamA || t.team === teamB)
      const league = leagueShift(players, idsA, idsB, teamB, teamA, giveTo, cats, inclusion)
      const snapshot = buildSnapshot(gaveA, gaveB, players, games, cats, impact, league)
      const poll = await createPoll(adminKey, {
        league_id: leagueId, team_a: ka, team_b: kb,
        players_a: gaveA.map((p) => ({ id: p.PLAYER_ID, name: p.PLAYER_NAME })),
        players_b: gaveB.map((p) => ({ id: p.PLAYER_ID, name: p.PLAYER_NAME })),
        snapshot, duration_hours: hours,
      })
      setCreated(poll)
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }

  if (created) {
    const text = pollAnnouncement(created)
    return (
      <div className="alert alert-success mt-3 mb-0">
        🗳️ <strong>Oylama #{created.id} açıldı</strong> ({created.voter_count} seçmen, {durationText((new Date(created.closes_at).getTime() - new Date(created.opens_at).getTime()) / 3_600_000)}). Lig sohbetine duyuru:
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
      <div className="d-flex flex-wrap justify-content-center align-items-center gap-2">
        <label className="small text-secondary" htmlFor="poll-hours">Süre</label>
        <div className="btn-group btn-group-sm" role="group" aria-label="Hazır süreler">
          {DURATION_PRESETS.map((h) => (
            <button key={h} type="button" className={`btn ${hours === h ? 'btn-accent' : 'btn-outline-secondary'}`} onClick={() => setHours(h)}>
              {h < 24 ? `${h} sa` : `${h / 24} gün`}
            </button>
          ))}
        </div>
        <div className="input-group input-group-sm" style={{ width: 120 }}>
          <input id="poll-hours" type="number" className="form-control" min={DURATION_MIN_HOURS} max={DURATION_MAX_HOURS} step={1}
            value={Number.isFinite(hours) ? hours : ''} onChange={(e) => setHours(e.target.value === '' ? NaN : Number(e.target.value))} />
          <span className="input-group-text">saat</span>
        </div>
        <button className="btn btn-outline-warning" disabled={busy || !!problem} onClick={open}
          title={problem || `Takası ${durationText(hours)} sürecek lig oylamasına aç`}>
          {busy ? 'Açılıyor…' : '🗳️ Oylamaya aç'}
        </button>
      </div>
      {problem && <div className="small text-secondary mt-1">{problem}</div>}
      {error && <div className="small text-danger mt-1">{error}</div>}
    </div>
  )
}
