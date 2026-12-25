import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useRef } from 'react'

import { refreshPollMs } from '../lib/refresh'
import { readStorage, writeStorage } from '../lib/storage'
import { newDeviceId } from '../lib/vote'
import { apiGet, apiPost } from './client'
import type {
  AppConfig, League, LeagueRefreshStatus, LeagueRequestStatus, Manager, ManagerSaved, MatchupList, PlayerGames, PlayerHistory, PlayerInjuryHistory,
  PlayerList, Poll, PollCheck, RuleTier, Schedule, TelegramStatus, TradeItem, TeamList, VoteChoice, VoteRule, VoterMe,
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

/** Yayındaki ligin son güncellenme zamanı ve bekleyen güncelleme (sıradayken sık, yoksa 2 dk'da bir sorulur). */
export const useLeagueRefresh = (leagueId: string) =>
  useQuery({
    queryKey: ['leagueRefresh', leagueId],
    queryFn: () => apiGet<LeagueRefreshStatus>(`/leagues/${leagueId}/refresh`),
    enabled: !!leagueId,
    refetchInterval: (q) => refreshPollMs(q.state.data),
    staleTime: 0,
    retry: false,
  })

export const requestLeagueRefresh = (leagueId: string) =>
  apiPost<LeagueRefreshStatus>(`/leagues/${leagueId}/refresh`, {})

export const usePlayers = (leagueId: string, enabled = true) =>
  useQuery({
    queryKey: ['players', leagueId],
    queryFn: () => apiGet<PlayerList>('/players', { league_id: leagueId || null }),
    enabled,
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  })

/** NBA maç takvimi (sezon boyunca neredeyse sabit) */
export const useSchedule = (enabled = true) =>
  useQuery({
    queryKey: ['schedule'],
    queryFn: () => apiGet<Schedule>('/schedule'),
    enabled,
    staleTime: 60 * 60_000,
    retry: false,
  })

/** Ligde gerçekleşen takaslar (takas karnesi) */
export const useTrades = (leagueId: string) =>
  useQuery({
    queryKey: ['trades', leagueId],
    queryFn: () => apiGet<{ items: TradeItem[] }>(`/leagues/${leagueId}/trades`),
    enabled: !!leagueId,
    staleTime: 10 * 60_000,
    retry: false,
  })

export const useTeams = (leagueId: string) =>
  useQuery({
    queryKey: ['teams', leagueId],
    queryFn: () => apiGet<TeamList>(`/leagues/${leagueId}/teams`),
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

// ---------- Maç kayıtları ----------
/** Son maçlar; `season` ile tüm sezon (oyuncu penceresi, limit = oynadığı maç). */
export const usePlayerGames = (playerId: number | null, leagueId: string, enabled = true, season = false) =>
  useQuery({
    queryKey: ['playerGames', playerId, leagueId, season],
    queryFn: () => apiGet<PlayerGames>(`/players/${playerId}/games`, { league_id: leagueId || null, limit: season ? 100 : null }),
    enabled: enabled && playerId !== null,
    staleTime: 10 * 60_000,
    retry: false,
  })

// ---------- Takas oylaması ----------
/** Cihaz kimliği: ilk istekte üretilip tarayıcıda saklanır (silinirse link bu cihazda çalışmaz; yönetici sıfırlar). */
export function deviceId(): string {
  let id = readStorage<string>('fp.deviceId', '')
  if (!/^[A-Za-z0-9_-]{16,100}$/.test(id)) {
    id = newDeviceId()
    writeStorage('fp.deviceId', id)
  }
  return id
}
const voteHeaders = (token: string) => ({ 'X-Vote-Token': token, 'X-Device-Id': deviceId() })
export const adminHeaders = (key: string) => ({ 'X-Admin-Key': key })
const POLL_REFRESH_MS = 60_000

export const useVoterMe = (token: string | null) =>
  useQuery({
    queryKey: ['voterMe', token],
    queryFn: () => apiGet<VoterMe>('/vote/me', {}, voteHeaders(token!)),
    enabled: !!token,
    refetchInterval: POLL_REFRESH_MS,
    retry: false,
  })

/** Telegram bildirimleri: kurulu mu, bu üye bağlı mı. Bağlanırken (watch) sık sorulur. */
export const useTelegram = (token: string, watch: boolean) =>
  useQuery({
    queryKey: ['telegram', token],
    queryFn: () => apiGet<TelegramStatus>('/vote/telegram', {}, voteHeaders(token)),
    refetchInterval: (q) => (watch && !q.state.data?.linked ? 5000 : false),
    retry: false,
  })
export const connectTelegram = (token: string) => apiPost<{ url: string }>('/vote/telegram', {}, voteHeaders(token))
export const unlinkTelegram = (token: string) => apiPost<TelegramStatus>('/vote/telegram/unlink', {}, voteHeaders(token))

export const usePoll = (pollId: number | null, token: string | null) =>
  useQuery({
    queryKey: ['poll', pollId, token],
    queryFn: () => apiGet<Poll>(`/polls/${pollId}`, {}, voteHeaders(token!)),
    enabled: pollId !== null && !!token,
    refetchInterval: POLL_REFRESH_MS,
    retry: false,
  })

export const castVote = (pollId: number, token: string, vote: VoteChoice, reason: string) =>
  apiPost<Poll>(`/polls/${pollId}/vote`, { vote, reason: reason.trim() || null }, voteHeaders(token))

export const useManagers = (leagueId: string, adminKey: string) =>
  useQuery({
    queryKey: ['managers', leagueId, adminKey],
    queryFn: () => apiGet<{ items: Manager[] }>('/admin/managers', { league_id: leagueId }, adminHeaders(adminKey)).then((r) => r.items),
    enabled: !!leagueId && !!adminKey,
    retry: false,
  })

export const useAdminPolls = (leagueId: string, adminKey: string) =>
  useQuery({
    queryKey: ['adminPolls', leagueId, adminKey],
    queryFn: () => apiGet<{ items: Poll[] }>('/admin/polls', { league_id: leagueId }, adminHeaders(adminKey)).then((r) => r.items),
    enabled: !!leagueId && !!adminKey,
    refetchInterval: POLL_REFRESH_MS,
    retry: false,
  })

export const saveManager = (adminKey: string, body: {
  league_id: string; team_key: string; display_name: string | null; rotate?: boolean; reset_device?: boolean
}) =>
  apiPost<ManagerSaved>('/admin/managers', body, adminHeaders(adminKey))

export const createPoll = (adminKey: string, body: {
  league_id: string; team_a: string; team_b: string
  players_a: { id: number; name: string }[]; players_b: { id: number; name: string }[]; snapshot: unknown
  duration_hours: number
}) => apiPost<Poll>('/admin/polls', body, adminHeaders(adminKey))

export const cancelPoll = (adminKey: string, leagueId: string, pollId: number) =>
  apiPost<Poll>(`/admin/polls/${pollId}/cancel?league_id=${encodeURIComponent(leagueId)}`, {}, adminHeaders(adminKey))

/** Açık oylama şimdi bitse geçer mi (sadece yönetici; istek üzerine, otomatik yenilenmez) */
export const checkPoll = (adminKey: string, leagueId: string, pollId: number) =>
  apiGet<PollCheck>(`/admin/polls/${pollId}/check`, { league_id: leagueId }, adminHeaders(adminKey))

export const useVoteRule = (leagueId: string, adminKey: string) =>
  useQuery({
    queryKey: ['voteRule', leagueId, adminKey],
    queryFn: () => apiGet<VoteRule>('/admin/vote-rule', { league_id: leagueId }, adminHeaders(adminKey)),
    enabled: !!leagueId && !!adminKey,
    retry: false,
  })

/** rule null → varsayılana dön */
export const saveVoteRule = (adminKey: string, leagueId: string, rule: RuleTier[] | null) =>
  apiPost<VoteRule>('/admin/vote-rule', { league_id: leagueId, rule }, adminHeaders(adminKey))
