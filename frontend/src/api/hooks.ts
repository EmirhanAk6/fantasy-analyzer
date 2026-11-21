import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useRef } from 'react'

import { apiGet, apiPost } from './client'
import type {
  AppConfig, League, LeagueRequestStatus, MatchupList, PlayerHistory, PlayerInjuryHistory, PlayerList, TeamList,
} from './types'

const MATCHUP_REFRESH_MS = 120_000

export const useConfig = () =>
  useQuery({ queryKey: ['config'], queryFn: () => apiGet<AppConfig>('/config'), staleTime: Infinity })

export const useLeagues = () =>
  useQuery({
    queryKey: ['leagues'],
    queryFn: () => apiGet<{ items: League[] }>('/leagues').then((r) => r.items),
    staleTime: 10 * 60_000,
    retry: false,
  })

/** Tek lig. Yayındaki sitede lig yayında değilse 404 (ApiError.status). */
export const useLeague = (leagueId: string, enabled = true) =>
  useQuery({
    queryKey: ['league', leagueId],
    queryFn: () => apiGet<League>(`/leagues/${leagueId}`),
    enabled: enabled && !!leagueId,
    staleTime: 10 * 60_000,
    retry: false,
  })

const REQUEST_POLL_MS = 3000

/** Lig isteği: ilk çağrıda istek gönderilir (POST), sonra sıradayken 3 sn'de bir durum sorulur. */
export const useLeagueRequest = (leagueId: string) => {
  const sent = useRef('')  // istek gönderilen lig
  return useQuery({
    queryKey: ['leagueRequest', leagueId],
    queryFn: () => {
      if (sent.current === leagueId) return apiGet<LeagueRequestStatus>(`/league-requests/${leagueId}`)
      sent.current = leagueId
      return apiPost<LeagueRequestStatus>('/league-requests', { league_id: leagueId })
    },
    refetchInterval: (q) => (q.state.data?.status === 'pending' ? REQUEST_POLL_MS : false),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  })
}

export const usePlayers = (leagueId: string, enabled = true) =>
  useQuery({
    queryKey: ['players', leagueId],
    queryFn: () => apiGet<PlayerList>('/players', { league_id: leagueId || null }),
    enabled,
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  })

export const useTeams = (leagueId: string, excludeInjured: boolean) =>
  useQuery({
    queryKey: ['teams', leagueId, excludeInjured],
    queryFn: () => apiGet<TeamList>(`/leagues/${leagueId}/teams`, { exclude_injured: excludeInjured }),
    enabled: !!leagueId,
    staleTime: 5 * 60_000,
    retry: false,
  })

/** week boşsa güncel hafta; güncel hafta 2 dakikada bir yenilenir. */
export const useMatchups = (leagueId: string, week: string, enabled = true) =>
  useQuery({
    queryKey: ['matchups', leagueId, week],
    queryFn: () => apiGet<MatchupList>(`/leagues/${leagueId}/matchups`, { week: week || null }),
    enabled: enabled && !!leagueId,
    refetchInterval: week ? false : MATCHUP_REFRESH_MS,
    retry: false,
  })

export const usePlayerHistory = (playerId: number | null, days = 60) =>
  useQuery({
    queryKey: ['playerHistory', playerId, days],
    queryFn: () => apiGet<PlayerHistory>(`/players/${playerId}/history`, { days }),
    enabled: playerId !== null,
    retry: false,
  })

export const usePlayerInjuries = (playerId: number | null) =>
  useQuery({
    queryKey: ['playerInjuries', playerId],
    queryFn: () => apiGet<PlayerInjuryHistory>(`/players/${playerId}/injuries`),
    enabled: playerId !== null,
    retry: false,
  })
