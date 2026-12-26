// Uygulama geneli durum: seçili lig, görünüm modu, punt kategorileri, takas listeleri.
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'

import type { Cat, Player } from './api/types'
import { useStoredState } from './lib/storage'
import { activeOverrides, DEFAULT_CATS, DEFAULT_ROSTER_LIMIT, orderCats, toggleOverride, type Inclusion, type RosterSlots, type StatMode } from './lib/stats'

/** Takas analizi sayfasının adresteki sekmesi */
export const TRADE_HASH = 'takas-analizi'

interface AppState {
  leagueId: string
  setLeagueId: (id: string) => void
  statMode: StatMode
  setStatMode: (m: StatMode) => void
  punts: Cat[]
  togglePunt: (c: Cat) => void
  /** Seçili ligin puanlanan kategorileri, gösterim sırasında (oyuncu listesinden gelir; bilinmiyorsa standart 9) */
  cats: Cat[]
  setLeagueCats: (c: Cat[] | undefined) => void
  tradeA: number[]
  tradeB: number[]
  /** Verilen oyuncu → gideceği takım (eklendiği andaki karşı takım). Birden çok takımla takas için. */
  giveTo: Record<number, string>
  addToTrade: (side: 'A' | 'B', playerId: number) => void
  removeFromTrade: (side: 'A' | 'B', playerId: number) => void
  /** Takas analizinde her tarafta seçili fantazi takımı */
  tradeTeams: { A: string; B: string }
  setTradeTeam: (side: 'A' | 'B', team: string) => void
  /** Takası baştan kurar ve takas analizi sayfasını açar (takas önerisinden ya da kayıttan): alınanlar, verilenler, benim takımım,
   *  karşı takım, verilenlerin gideceği takımlar (yoksa hepsi karşı takıma) */
  loadTrade: (receive: number[], give: number[], myTeam: string, otherTeam: string, dest?: Record<number, string>) => void
  playerModal: number | null
  openPlayer: (id: number | null) => void
  /** Ayarlar penceresi açık mı (menüden ya da sayfalardaki bağlantılardan açılır) */
  settingsOpen: boolean
  setSettingsOpen: (v: boolean) => void
  /** Takım toplamlarına kimlerin katılacağı (genel anahtar + oyuncu bazında seçim; tarayıcıda hatırlanır) */
  inclusion: Inclusion
  setIncludeInjured: (v: boolean) => void
  togglePlayerInclusion: (p: Player) => void
  resetInclusion: () => void
  /** Oyuncu bazında Σ düğmesi kullanılsın mı (Ayarlar; kapalıyken düğme gizli, elle seçimler hesaba girmez) */
  manualInclusionOn: boolean
  setManualInclusionOn: (v: boolean) => void
  /** Kayıtlı elle seçim sayısı (ayar kapalıyken de) */
  manualInclusionCount: number
  /** Kadro sınırı (isteğe bağlı): açık/kapalı + seçili ligin sınırı (lig başına hatırlanır, varsayılan 14) */
  rosterLimitOn: boolean
  setRosterLimitOn: (v: boolean) => void
  /** Seçili ligin aktif kadro yeri: lig için girilen sayı, yoksa lig ayarı (`rosterSlots.active`), o da yoksa 14 */
  rosterLimit: number
  setRosterLimit: (n: number) => void
  /** Sayı elle girildi mi (lig ayarından farklı olabilir) */
  rosterLimitCustom: boolean
  /** Elle girilen sayıyı sil: lig ayarına dön */
  resetRosterLimit: () => void
  /** Ligin kadro yerleri (Yahoo lig ayarı; oyuncu listesiyle gelir) */
  rosterSlots: RosterSlots | null
  setRosterSlots: (s: RosterSlots | null | undefined) => void
}

const Ctx = createContext<AppState | null>(null)

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [leagueId, setLeagueId] = useStoredState('fp.leagueId', '')
  const [statMode, setStatMode] = useStoredState<StatMode>('fp.statMode', 'avg')
  const [punts, setPunts] = useStoredState<Cat[]>('fp.punts', [])
  const [leagueCats, setLeagueCatsRaw] = useState<Cat[]>(DEFAULT_CATS)
  const cats = useMemo(() => orderCats(leagueCats), [leagueCats])
  const setLeagueCats = useCallback((c: Cat[] | undefined) => {
    const next = c && c.length ? c : DEFAULT_CATS
    setLeagueCatsRaw((prev) => (prev.join() === next.join() ? prev : next))
  }, [])
  const [tradeA, setTradeA] = useState<number[]>([])
  const [tradeB, setTradeB] = useState<number[]>([])
  const [tradeTeams, setTradeTeams] = useState<{ A: string; B: string }>({ A: '', B: '' })
  const [giveTo, setGiveTo] = useState<Record<number, string>>({})
  const [playerModal, openPlayer] = useState<number | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [includeInjured, setIncludeInjured] = useStoredState('fp.includeInjured', false)
  const [overrides, setOverrides] = useStoredState<Record<number, boolean>>('fp.inclusion', {})
  // Varsayılan kapalı; daha önce elle seçim yapmış olanın seçimleri kaybolmasın diye onda açık başlar
  const [manualInclusionOn, setManualInclusionOn] = useStoredState('fp.manualInclusion', Object.keys(overrides).length > 0)
  const [rosterLimitOn, setRosterLimitOn] = useStoredState('fp.rosterLimitOn', false)
  const [rosterLimits, setRosterLimits] = useStoredState<Record<string, number>>('fp.rosterLimit', {})
  const [rosterSlots, setRosterSlotsRaw] = useState<RosterSlots | null>(null)
  const setRosterSlots = useCallback((s: RosterSlots | null | undefined) => {
    const next = s ?? null
    setRosterSlotsRaw((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
  }, [])
  const rosterLimitCustom = rosterLimits[leagueId] !== undefined
  const rosterLimit = rosterLimits[leagueId] ?? rosterSlots?.active ?? DEFAULT_ROSTER_LIMIT
  const setRosterLimit = useCallback(
    (n: number) => setRosterLimits((m) => ({ ...m, [leagueId]: n })),
    [leagueId, setRosterLimits],
  )
  const resetRosterLimit = useCallback(
    () => setRosterLimits((m) => {
      const next = { ...m }
      delete next[leagueId]
      return next
    }),
    [leagueId, setRosterLimits],
  )
  const inclusion = useMemo(
    () => ({ includeInjured, overrides: activeOverrides(manualInclusionOn, overrides), rosterLimit: rosterLimitOn ? rosterLimit : null }),
    [includeInjured, manualInclusionOn, overrides, rosterLimitOn, rosterLimit],
  )
  const togglePlayerInclusion = useCallback(
    (p: Player) => setOverrides(toggleOverride({ includeInjured, overrides, rosterLimit: null }, p)),
    [includeInjured, overrides, setOverrides],
  )
  const manualInclusionCount = Object.keys(overrides).length
  const resetInclusion = useCallback(() => setOverrides({}), [setOverrides])

  const togglePunt = useCallback(
    (c: Cat) => setPunts((p) => (p.includes(c) ? p.filter((x) => x !== c) : [...p, c])),
    [setPunts],
  )
  const dropGive = (id: number) => setGiveTo((g) => {
    if (!(id in g)) return g
    const next = { ...g }
    delete next[id]
    return next
  })
  // Oyuncu aynı anda iki tarafta olamaz: bir tarafa eklenince diğerinden çıkar.
  // Verilen oyuncu, eklendiği anda seçili karşı takıma (A) gider; sonra A değişse de hedefi değişmez.
  const addToTrade = useCallback((side: 'A' | 'B', id: number) => {
    const [set, other] = side === 'A' ? [setTradeA, setTradeB] : [setTradeB, setTradeA]
    set((list) => (list.includes(id) ? list : [...list, id]))
    other((list) => list.filter((x) => x !== id))
    if (side === 'B') {
      if (tradeTeams.A) setGiveTo((g) => (g[id] ? g : { ...g, [id]: tradeTeams.A }))
    } else {
      dropGive(id)
    }
  }, [tradeTeams.A])
  // Karşı takım değişince, henüz hedefi olmayan verilenler önceki karşı takıma sabitlenir
  const setTradeTeam = useCallback((side: 'A' | 'B', team: string) => {
    if (side === 'A' && tradeTeams.A && tradeTeams.A !== team) {
      const prev = tradeTeams.A
      setGiveTo((g) => {
        const next = { ...g }
        for (const id of tradeB) if (!next[id]) next[id] = prev
        return next
      })
    }
    setTradeTeams((t) => ({ ...t, [side]: team }))
  }, [tradeTeams.A, tradeB])
  const loadTrade = useCallback((receive: number[], give: number[], myTeam: string, otherTeam: string, dest?: Record<number, string>) => {
    setTradeA(receive)
    setTradeB(give)
    setGiveTo(dest ?? Object.fromEntries(give.map((id) => [id, otherTeam])))
    setTradeTeams({ A: otherTeam, B: myTeam })
    window.location.hash = TRADE_HASH
  }, [])
  const removeFromTrade = useCallback((side: 'A' | 'B', id: number) => {
    const set = side === 'A' ? setTradeA : setTradeB
    set((list) => list.filter((x) => x !== id))
    if (side === 'B') dropGive(id)
  }, [])

  const value = useMemo(
    () => ({
      leagueId, setLeagueId, statMode, setStatMode, punts, togglePunt, cats, setLeagueCats,
      tradeA, tradeB, giveTo, addToTrade, removeFromTrade, tradeTeams, setTradeTeam, loadTrade, playerModal, openPlayer,
      settingsOpen, setSettingsOpen,
      inclusion, setIncludeInjured, togglePlayerInclusion, resetInclusion,
      manualInclusionOn, setManualInclusionOn, manualInclusionCount,
      rosterLimitOn, setRosterLimitOn, rosterLimit, setRosterLimit, rosterLimitCustom, resetRosterLimit, rosterSlots, setRosterSlots,
    }),
    [leagueId, setLeagueId, statMode, setStatMode, punts, togglePunt, cats, setLeagueCats, tradeA, tradeB, giveTo, addToTrade, removeFromTrade, tradeTeams, setTradeTeam, loadTrade, playerModal, settingsOpen, inclusion, setIncludeInjured, togglePlayerInclusion, resetInclusion, manualInclusionOn, setManualInclusionOn, manualInclusionCount, rosterLimitOn, setRosterLimitOn, rosterLimit, setRosterLimit, rosterLimitCustom, resetRosterLimit, rosterSlots, setRosterSlots],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAppState() {
  const v = useContext(Ctx)
  if (!v) throw new Error('AppStateProvider eksik')
  return v
}
