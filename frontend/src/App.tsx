import { useQueryClient } from '@tanstack/react-query'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'

import { ApiError } from './api/client'
import type { League } from './api/types'
import { useConfig, useLeague, useLeagues, useMatchups, usePlayers, useVoterMe } from './api/hooks'
import { Alert } from './components/Badges'
import { BASE_VIEWS, NavBar, VIEW_HASH, VIEW_TEXT, type View } from './components/NavBar'
import { RefreshBar } from './components/RefreshBar'
import { SettingsModal } from './components/SettingsModal'
import { WeekBar } from './components/WeekBar'
import { placeToRestore, rememberLeague, type LastPlace, type RecentLeague } from './lib/leagueUrl'
import { readStorage, useStoredState, writeStorage } from './lib/storage'
import { parseVoteHash, VOTE_HASH } from './lib/vote'
import { useAppState } from './state'
import { useUrlLeague } from './urlLeague'
import { AdminView } from './views/AdminView'
import { CompareView } from './views/CompareView'
import { GamesView } from './views/GamesView'
import { LeagueRequestView } from './views/LeagueRequestView'
import { PickupView } from './views/PickupView'
import { ScheduleView } from './views/ScheduleView'
import { StartView } from './views/StartView'
import { TradeHeader, TradeView } from './views/TradeView'
import { TradeReportView } from './views/TradeReportView'
import { TradeSuggestView } from './views/TradeSuggestView'

// Grafik kütüphanesi büyük; sadece oyuncu penceresi açılınca yüklenir
const PlayerModal = lazy(() => import('./components/PlayerModal').then((m) => ({ default: m.PlayerModal })))
import { MatchupsView } from './views/MatchupsView'
import { PlayersView } from './views/PlayersView'
import { VoteView } from './views/VoteView'

// Kişisel oylama linki (#oylama/ANAHTAR): anahtar tarayıcıya kaydedilir, adresten silinir (ekran görüntüsüyle sızmasın)
const captured = parseVoteHash(window.location.hash)
if (captured) {
  // Önceki link saklanır: yeni link bu cihazda reddedilirse (cihaz başka takıma bağlı) kendi linkine dönülebilsin
  const previous = readStorage<string | null>('fp.voteToken', null)
  if (previous && previous !== captured) writeStorage('fp.voteTokenPrev', previous)
  writeStorage('fp.voteToken', captured)
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${VOTE_HASH}`)
}

function viewFromHash(): View {
  const h = window.location.hash.slice(1)
  return (Object.keys(VIEW_HASH) as View[]).find((v) => VIEW_HASH[v] === h) ?? 'players'
}

export default function App() {
  const { leagueId, setLeagueId, playerModal, setLeagueCats, setRosterSlots, settingsOpen } = useAppState()
  const [view, setView] = useState<View>(viewFromHash)
  const [week, setWeek] = useState('')

  const config = useConfig()
  const leagues = useLeagues()
  const isPublic = !!config.data?.public
  const queryClient = useQueryClient()

  // Yayındaki sitede lig adreste (?lig=); yoksa başlangıç sayfası. Lig yayında değilse istek ekranı.
  const [urlLeague, goLeague] = useUrlLeague()
  const [recent, setRecent] = useStoredState<RecentLeague[]>('fp.recentLeagues', [])
  const leagueCheck = useLeague(leagueId, isPublic)
  const notPublished = isPublic && leagueCheck.error instanceof ApiError && leagueCheck.error.status === 404
  const ready = !!config.data && (!isPublic || (!!leagueId && leagueId === urlLeague && !!leagueCheck.data))

  const players = usePlayers(leagueId, ready)
  // Ligin kategorileri (ör. 3P% ve DD'li lig) tüm tablolara ve takas hesabına uygulanır
  useEffect(() => { if (players.data) setLeagueCats(players.data.categories) }, [players.data, setLeagueCats])
  // Ligin kadro yerleri (Yahoo lig ayarı): kadro sınırı ve takaslarda bırakma hesabı
  useEffect(() => { setRosterSlots(players.data?.roster_slots) }, [players.data, setRosterSlots])
  const weekly = view === 'matchups' || view === 'compare'
  const matchups = useMatchups(ready ? leagueId : '', week, weekly)
  // Güncel hafta (tahmin sadece onun için): hafta elle güncel haftanın numarasına getirilse de tanınır
  const thisWeek = useMatchups(ready ? leagueId : '', '', weekly || view === 'pickup')
  const currentWeek = thisWeek.data?.week ?? null
  const isCurrent = !week || week === currentWeek
  // Takas oylaması sadece VOTE_LEAGUE_ID'deki liglerde; yönetim sekmesi yönetici anahtarı girilmişse menüde
  const voteEnabled = !!leagueId && !!config.data?.vote_league_ids?.includes(leagueId)
  const [voteToken, setVoteToken] = useStoredState<string | null>('fp.voteToken', null)
  const views: View[] = voteEnabled
    ? [...BASE_VIEWS, 'vote', ...(readStorage('fp.adminKey', '') || view === 'admin' ? ['admin' as View] : [])]
    : BASE_VIEWS
  // Oyunu bekleyen oylama sayısı (menüde rozet)
  const voter = useVoterMe(voteEnabled ? voteToken : null)
  const waitingVotes = voter.data?.league_id === leagueId ? voter.data.polls.filter((p) => p.can_vote).length : 0

  // Son kalınan yer (lig + sekme): site tekrar açılınca oraya dönülür. Adreste lig/sekme varsa o geçerli.
  const [lastPlace, setLastPlace] = useStoredState<LastPlace | null>('fp.lastPlace', null)
  const matchupsY = useRef<number | null>(null)
  const [fromMatchups, setFromMatchups] = useState(false)
  const openCompare = () => { matchupsY.current = window.scrollY; setFromMatchups(true) }
  const initialTab = useRef(window.location.hash.slice(1))
  // State (ref değil): kaydetme, geri dönülen yer adrese yazıldıktan sonraki çizimde başlar; önce yapılırsa son yeri siler
  const [placeReady, setPlaceReady] = useState(false)
  useEffect(() => {
    if (!config.data || placeReady) return
    setPlaceReady(true)
    if (isPublic) {
      const place = placeToRestore(urlLeague, initialTab.current, lastPlace)
      if (place) {
        goLeague(place.league, { tab: place.tab, replace: true })
        setView(viewFromHash())
        return
      }
    }
    // Panelde (ya da yayında adresteki ligde) sadece sekme
    if (!initialTab.current && lastPlace?.tab && (!isPublic || urlLeague)) {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${lastPlace.tab}`)
      setView(viewFromHash())
    }
  }, [config.data, placeReady, isPublic, urlLeague, lastPlace, goLeague])
  useEffect(() => {
    if (!placeReady) return
    setLastPlace({ league: isPublic ? urlLeague : leagueId, tab: VIEW_HASH[view] })
  }, [placeReady, isPublic, urlLeague, leagueId, view, setLastPlace])

  useEffect(() => {
    const onHash = () => {
      const next = viewFromHash()
      setView(next)
      // "Ayrıntılı karşılaştır"dan dönünce eşleşme listesinde kalınan yere gelinir
      const y = next === 'matchups' ? matchupsY.current : null
      if (next !== 'compare') { matchupsY.current = null; setFromMatchups(false) }
      if (y === null) window.scrollTo({ top: 0, behavior: 'instant' })
      else requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo({ top: y, behavior: 'instant' })))
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  // İlk açılış: kayıtlı lig yoksa varsayılan lig, o da yoksa hesaptaki ilk lig.
  // Yayın modunda lig her zaman adresten gelir.
  useEffect(() => {
    if (config.isLoading) return
    if (isPublic) {
      if (leagueId !== urlLeague) setLeagueId(urlLeague)
      return
    }
    if (leagueId || leagues.isLoading) return
    const first = config.data?.default_league_id || leagues.data?.[0]?.id
    if (first) setLeagueId(first)
  }, [leagueId, urlLeague, isPublic, config.isLoading, leagues.isLoading, config.data, leagues.data, setLeagueId])

  // Açılan ligi "Son açtıkların" listesine ekle
  const opened = isPublic ? leagueCheck.data : undefined
  useEffect(() => {
    if (opened) setRecent((list) => rememberLeague(list, { id: opened.id, name: opened.name }))
  }, [opened, setRecent])

  const openLeague = useCallback((id: string) => {
    goLeague(id)
    setView(viewFromHash())
  }, [goLeague])
  // İstenen lig yayına girdi: lig ve (404 almış) diğer sorgular yenilenir
  const onLeagueReady = useCallback(() => { queryClient.invalidateQueries() }, [queryClient])

  // Lig değişince hafta sıfırlanır
  useEffect(() => setWeek(''), [leagueId])

  const league = leagues.data?.find((l) => l.id === leagueId) ?? (isPublic ? leagueCheck.data : undefined)
  const leagueName = league?.name ?? (leagueId ? `Lig ${leagueId}` : isPublic ? 'Başlangıç' : 'Lig seçilmedi')
  useEffect(() => { document.title = `${leagueName} · NBA Fantazi Paneli` }, [leagueName])

  const allPlayers = players.data?.items ?? []
  const modalPlayer = playerModal === null ? undefined : allPlayers.find((p) => p.PLAYER_ID === playerModal)

  // Yayındaki site: başlangıç sayfası / lig isteği / yükleniyor
  let gate: React.ReactNode = null
  if (isPublic && !urlLeague) {
    gate = <StartView featured={leagues.data ?? []} recent={recent} onOpen={openLeague} />
  } else if (isPublic && notPublished) {
    gate = <LeagueRequestView leagueId={urlLeague} onReady={onLeagueReady} onBack={() => openLeague('')} />
  } else if (isPublic && leagueCheck.error) {
    gate = <Alert>{leagueCheck.error.message}</Alert>
  } else if (isPublic && !ready) {
    gate = <div className="text-secondary">Yükleniyor…</div>
  }

  const current = league ?? (isPublic && urlLeague ? { id: urlLeague, name: `Lig ${urlLeague}` } : undefined)
  const navLeagues = isPublic ? publicMenu(leagues.data ?? [], recent, current) : leagues.data ?? []

  return (
    <>
      <div className="fp-shell">
      <NavBar view={view} views={views} leagues={navLeagues} isPublic={isPublic} leagueName={leagueName}
        onSelectLeague={isPublic ? openLeague : undefined} showViews={!gate} badges={{ vote: waitingVotes }} />
      <main className="fp-main">
        {gate}
        {!gate && <>
        {leagues.error && !isPublic && (
          <Alert small>
            Yahoo lig listesi alınamadı: {leagues.error.message}
            <br />Giriş için terminalde <code>python -m app.sources.yahoo_bot --login</code> çalıştır.
            Bu arada menüden <strong>➕ ID ile lig aç</strong> diyebilirsin.
          </Alert>
        )}

        {(view === 'players' || view === 'schedule' || view === 'games' || view === 'suggest' || view === 'pickup' || view === 'report' || weekly) && <h1 className="fp-page-title">{VIEW_TEXT[view]}</h1>}
        {view === 'trade' && <TradeHeader />}
        {/* Yan yana bileşenlerin key'i farklı olmalı: aynı key (leagueId) React'in eski satırı silmeyip çoğaltmasına yol açıyordu */}
        {isPublic && (view === 'players' || view === 'trade' || view === 'suggest' || view === 'pickup' || weekly) && <RefreshBar key={`refresh-${leagueId}`} leagueId={leagueId} />}
        {view === 'players' && <PlayersView data={players.data} loading={players.isLoading} error={players.error} />}

        {view === 'schedule' && (
          <ScheduleView key={`schedule-${leagueId}`} players={allPlayers} loading={players.isLoading} error={players.error}
            leagueId={leagueId} myTeamName={league?.my_team_name ?? null} />
        )}

        {view === 'games' && <GamesView key={`games-${leagueId}`} players={allPlayers} leagueId={leagueId} myTeamName={league?.my_team_name ?? null} />}

        {view === 'trade' && (
          <TradeView key={`trade-${leagueId}`} leagueName={leagueName} players={allPlayers} loading={players.isLoading} error={players.error}
            myTeamName={league?.my_team_name ?? null} />
        )}

        {view === 'suggest' && (
          <TradeSuggestView data={players.data} loading={players.isLoading} error={players.error}
            myTeamName={league?.my_team_name ?? null} />
        )}

        {view === 'report' && <TradeReportView key={`report-${leagueId}`} leagueId={leagueId} />}

        {view === 'pickup' && (
          <PickupView key={`pickup-${leagueId}`} players={allPlayers} loading={players.isLoading} error={players.error}
            matchups={thisWeek.data} leagueId={leagueId} myTeamName={league?.my_team_name ?? null} />
        )}

        {(view === 'vote' || view === 'admin') && (
          !voteEnabled ? <Alert kind="info">Bu ligde takas oylaması kapalı.</Alert>
            : view === 'vote' ? <VoteView leagueName={leagueName} token={voteToken} setToken={setVoteToken} leagueId={leagueId} players={allPlayers} />
            : <AdminView leagueId={leagueId} />
        )}

        {weekly && (
          leagueId ? (
            <>
              <WeekBar leagueName={leagueName} week={week} setWeek={setWeek} currentWeek={matchups.data?.week ?? null}
                updatedAt={isPublic ? 0 : matchups.dataUpdatedAt} submitText={isPublic ? 'Göster' : 'Yenile'} onRefresh={() => matchups.refetch()} />
              {view === 'matchups' && <MatchupsView data={matchups.data} loading={matchups.isLoading} error={matchups.error} players={allPlayers} onCompare={openCompare}
                leagueId={leagueId} isCurrent={isCurrent} myTeamId={league?.my_team_id ?? null} />}
              {view === 'compare' && <CompareView data={matchups.data} leagueId={leagueId} myTeamId={league?.my_team_id ?? null} players={allPlayers} isCurrent={isCurrent} showBack={fromMatchups} />}
            </>
          ) : <div className="text-secondary">Önce menüden bir lig seç.</div>
        )}
        </>}
      </main>
      </div>

      {settingsOpen && !gate && <SettingsModal />}
      {modalPlayer && <Suspense fallback={null}><PlayerModal player={modalPlayer} /></Suspense>}
    </>
  )
}

/** Yayındaki sitenin lig menüsü: öne çıkan ligler, son açılanlar ve açık olan lig (tekrarsız). */
function publicMenu(featured: League[], recent: RecentLeague[], current?: RecentLeague): League[] {
  const out: League[] = [...featured]
  const add = (l: { id: string; name: string }) => {
    if (!out.some((x) => x.id === l.id)) out.push({ id: l.id, name: l.name, my_team_id: null, my_team_name: null })
  }
  if (current) add(current)
  recent.forEach(add)
  return out
}
