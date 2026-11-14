import { keepPreviousData, useQuery } from '@tanstack/react-query'

import { apiGet } from './client'
import type {
  AppConfig, League, MatchupList, PlayerHistory, PlayerInjuryHistory, PlayerList, TeamList,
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

export const usePlayers = (leagueId: string) =>
  useQuery({
    queryKey: ['players', leagueId],
    queryFn: () => apiGet<PlayerList>('/players', { league_id: leagueId || null }),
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
