// Uygulama geneli durum: seçili lig, görünüm modu, punt kategorileri, takas listeleri.
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'

import type { Cat } from './api/types'
import { useStoredState } from './lib/storage'
import type { StatMode } from './lib/stats'

interface AppState {
  leagueId: string
  setLeagueId: (id: string) => void
  statMode: StatMode
  setStatMode: (m: StatMode) => void
  punts: Cat[]
  togglePunt: (c: Cat) => void
  tradeA: number[]
  tradeB: number[]
  addToTrade: (side: 'A' | 'B', playerId: number) => void
  removeFromTrade: (side: 'A' | 'B', playerId: number) => void
  /** Takas penceresinde her tarafta seçili fantazi takımı */
  tradeTeams: { A: string; B: string }
  setTradeTeam: (side: 'A' | 'B', team: string) => void
  tradeOpen: boolean
  setTradeOpen: (v: boolean) => void
  playerModal: number | null
  openPlayer: (id: number | null) => void
}

const Ctx = createContext<AppState | null>(null)

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [leagueId, setLeagueId] = useStoredState('fp.leagueId', '')
  const [statMode, setStatMode] = useState<StatMode>('avg')
  const [punts, setPunts] = useStoredState<Cat[]>('fp.punts', [])
  const [tradeA, setTradeA] = useState<number[]>([])
  const [tradeB, setTradeB] = useState<number[]>([])
  const [tradeTeams, setTradeTeams] = useState<{ A: string; B: string }>({ A: '', B: '' })
  const [tradeOpen, setTradeOpen] = useState(false)
  const [playerModal, openPlayer] = useState<number | null>(null)

  const togglePunt = useCallback(
    (c: Cat) => setPunts((p) => (p.includes(c) ? p.filter((x) => x !== c) : [...p, c])),
    [setPunts],
  )
  // Oyuncu aynı anda iki tarafta olamaz: bir tarafa eklenince diğerinden çıkar
  const addToTrade = useCallback((side: 'A' | 'B', id: number) => {
    const [set, other] = side === 'A' ? [setTradeA, setTradeB] : [setTradeB, setTradeA]
    set((list) => (list.includes(id) ? list : [...list, id]))
    other((list) => list.filter((x) => x !== id))
  }, [])
  const setTradeTeam = useCallback((side: 'A' | 'B', team: string) => {
    setTradeTeams((t) => ({ ...t, [side]: team }))
  }, [])
  const removeFromTrade = useCallback((side: 'A' | 'B', id: number) => {
    const set = side === 'A' ? setTradeA : setTradeB
    set((list) => list.filter((x) => x !== id))
  }, [])

  const value = useMemo(
    () => ({
      leagueId, setLeagueId, statMode, setStatMode, punts, togglePunt,
      tradeA, tradeB, addToTrade, removeFromTrade, tradeTeams, setTradeTeam, tradeOpen, setTradeOpen, playerModal, openPlayer,
    }),
    [leagueId, setLeagueId, statMode, punts, togglePunt, tradeA, tradeB, addToTrade, removeFromTrade, tradeTeams, setTradeTeam, tradeOpen, playerModal],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAppState() {
  const v = useContext(Ctx)
  if (!v) throw new Error('AppStateProvider eksik')
  return v
}
