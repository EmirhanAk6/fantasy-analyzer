import { lazy, Suspense, useEffect, useState } from 'react'

import { useConfig, useLeagues, useMatchups, usePlayers } from './api/hooks'
import { Alert } from './components/Badges'
import { NavBar, VIEW_HASH, type View } from './components/NavBar'
import { TradeModal } from './components/TradeModal'
import { WeekBar } from './components/WeekBar'
import { useAppState } from './state'
import { CompareView } from './views/CompareView'

// Grafik kütüphanesi büyük; sadece oyuncu penceresi açılınca yüklenir
const PlayerModal = lazy(() => import('./components/PlayerModal').then((m) => ({ default: m.PlayerModal })))
import { MatchupsView } from './views/MatchupsView'
import { PlayersView } from './views/PlayersView'

function viewFromHash(): View {
  const h = window.location.hash.slice(1)
  return (Object.keys(VIEW_HASH) as View[]).find((v) => VIEW_HASH[v] === h) ?? 'players'
}

export default function App() {
  const { leagueId, setLeagueId, tradeOpen, playerModal } = useAppState()
  const [view, setView] = useState<View>(viewFromHash)
  const [week, setWeek] = useState('')

  const config = useConfig()
  const leagues = useLeagues()
  const players = usePlayers(leagueId)
  const matchups = useMatchups(leagueId, week, view !== 'players')

  useEffect(() => {
    const onHash = () => { setView(viewFromHash()); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const isPublic = !!config.data?.public

  // İlk açılış: kayıtlı lig yoksa varsayılan lig, o da yoksa hesaptaki ilk lig.
  // Yayın modunda kayıtlı lig yayında değilse (ya da liste alınamadıysa) varsayılan lig.
  useEffect(() => {
    const publicLeague = config.data?.public ? config.data.default_league_id : null
    if (publicLeague) {
      if (leagues.isLoading) return
      const published = leagues.data?.some((l) => l.id === leagueId)
      if (!published && leagueId !== publicLeague) setLeagueId(publicLeague)
      return
    }
    if (leagueId || config.isLoading || leagues.isLoading) return
    const first = config.data?.default_league_id || leagues.data?.[0]?.id
    if (first) setLeagueId(first)
  }, [leagueId, config.isLoading, leagues.isLoading, config.data, leagues.data, setLeagueId])

  // Lig değişince hafta sıfırlanır
  useEffect(() => setWeek(''), [leagueId])

  const league = leagues.data?.find((l) => l.id === leagueId)
  const leagueName = league?.name ?? (leagueId ? `Lig ${leagueId}` : 'Lig seçilmedi')
  useEffect(() => { document.title = `${leagueName} · NBA Fantazi Paneli` }, [leagueName])

  const allPlayers = players.data?.items ?? []
  const modalPlayer = playerModal === null ? undefined : allPlayers.find((p) => p.PLAYER_ID === playerModal)

  return (
    <>
      <NavBar view={view} leagues={leagues.data ?? []} isPublic={isPublic} leagueName={leagueName} />
      <div className="container-fluid px-4 pb-4">
        {leagues.error && !isPublic && (
          <Alert small>
            Yahoo lig listesi alınamadı: {leagues.error.message}
            <br />Giriş için terminalde <code>python -m app.sources.yahoo_bot --login</code> çalıştır.
            Bu arada menüden <strong>➕ ID ile lig aç</strong> diyebilirsin.
          </Alert>
        )}

        {view === 'players' && <PlayersView data={players.data} loading={players.isLoading} error={players.error} />}

        {view !== 'players' && (
          leagueId ? (
            <>
              <WeekBar leagueName={leagueName} week={week} setWeek={setWeek} currentWeek={matchups.data?.week ?? null}
                updatedAt={matchups.dataUpdatedAt} onRefresh={() => matchups.refetch()} />
              {view === 'matchups' && <MatchupsView data={matchups.data} loading={matchups.isLoading} error={matchups.error} />}
              {view === 'compare' && <CompareView data={matchups.data} leagueId={leagueId} myTeamId={league?.my_team_id ?? null} />}
            </>
          ) : <div className="text-secondary">Önce menüden bir lig seç.</div>
        )}
      </div>

      {tradeOpen && <TradeModal players={allPlayers} myTeamName={league?.my_team_name ?? null} />}
      {modalPlayer && <Suspense fallback={null}><PlayerModal player={modalPlayer} /></Suspense>}
    </>
  )
}
