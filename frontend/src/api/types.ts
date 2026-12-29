// /api/v1 yanıt tipleri (backend: app/schemas.py)

/** Kategori iç adları. Standart 9 kategori + bazı liglerin kullandığı ekler (3PT%, DD, TD, OREB, DREB, A/T, FGM, FTM). */
export type Cat =
  | 'PTS' | 'REB' | 'AST' | 'STL' | 'BLK' | 'FG3M' | 'FG_PCT' | 'FT_PCT' | 'TOV'
  | 'FG3_PCT' | 'DD2' | 'TD3' | 'OREB' | 'DREB' | 'ATO' | 'FGM' | 'FTM'

/** Oyuncu satırı. Hesaplanan tüm sütunlar gelir (PTS, PTS_Z, PTS_L15, PTS_TOT, PTS_ROS, ...). */
export interface Player {
  PLAYER_ID: number
  PLAYER_NAME: string
  TEAM_ABBREVIATION: string | null
  FANTASY_TEAM: string
  POSITION: string
  TOTAL_Z: number
  GP: number
  GP_L15: number
  GP_ROS: number
  GP_REMAINING: number
  GP_MISSED_INJ: number | null
  INJ_STATUS: string
  INJ_TYPE: string | null
  INJ_RETURN: string | null
  INJ_NOTE: string | null
  /** Dönüşe kalan takım maçı (takvimden; dönüş tarihi yoksa null) */
  INJ_GAMES_LEFT?: number | null
  /** Yahoo'da IL yerinde mi (serbest oyuncuda ve yer okunamadıysa null; eski yayın verisinde yok) */
  ON_IL?: boolean | null
  /** Bu sezonun ortalamadaki payı (1 = sadece bu sezon; <1 ise az maç, geçen sezonla harmanlandı) */
  EXP_W?: number
  /** Geçen sezon oynadığı maç */
  PREV_GP?: number
  /** Kalan sezon oynama oranı (sakatlıkla kaçırılan maçlar hariç) */
  AVAILABILITY?: number
  /** Bu sezon sakatlıkla kaçırdığı tahmini maç (yedek yöntem) */
  GP_MISSED_PAST?: number
  /** Oynama oranı dökümü (son 2 sezon + bu sezon maç kayıtlarından; yoksa yedek yöntem kullanılmıştır) */
  AV_B2B?: number
  AV_OTHER?: number
  AV_END?: number
  AV_HIST_GP?: number
  AV_HIST_TEAM_GP?: number
  AV_SERIOUS_N?: number
  AV_SERIOUS_GP?: number
  [key: string]: unknown
}

/** Ligin kadro yerleri (Yahoo lig ayarı: "Roster Positions") */
export interface RosterSlots {
  /** Aktif yer: başlangıç slotları + yedek (BN) */
  active: number
  /** IL / IL+ yeri */
  il: number
  positions: string[]
  /** IL'e konabilen durumlar (ör. "Out (short-term injury)", "Questionable"); boşsa sadece uzun süreli sakatlar */
  il_statuses: string[]
}

export interface PlayerList {
  league_id: string | null
  /** Ligin puanlanan kategorileri (TOTAL_Z bunlarla) */
  categories?: Cat[]
  /** Ligin kadro yerleri (Yahoo lig ayarı); okunamadıysa yok */
  roster_slots?: RosterSlots | null
  rosters_error: string | null
  total: number
  count: number
  items: Player[]
}

export interface League {
  id: string
  name: string
  my_team_id: string | null
  my_team_name: string | null
  /** Yayındaki sitede: yayıncının ligi (menüde herkese görünür) */
  featured?: boolean
}

/** Yayındaki sitede ID ile açılan ligin durumu */
export interface LeagueRequestStatus {
  league_id: string
  /** ready: yayında, pending: sırada, error: açılamadı (ör. özel lig), none: istenmemiş */
  status: 'ready' | 'pending' | 'error' | 'none'
  error: string | null
  /** Bekleyenler arasında sıra (1 = sıradaki) */
  queue: number | null
}

/** "Güncelle" düğmesinin durumu (yayındaki site) */
export interface LeagueRefreshStatus {
  league_id: string
  status: 'idle' | 'pending' | 'error'
  error: string | null
  /** Ligin Yahoo'dan son okunduğu an (ISO) */
  refreshed_at: string | null
  /** Yeniden güncellenebilmesine kalan saniye */
  retry_in: number
  /** Veriyi gönderen bilgisayar açık mı */
  publisher_online: boolean
}

export interface AppConfig {
  /** Takas oylaması açık ligler */
  vote_league_ids?: string[]
  season: string
  default_league_id: string | null
  categories: Cat[]
  min_minutes: number
  /** Yayın modu: şifresiz, veri yayından; lig adreste (?lig=) */
  public?: boolean
}

export interface InjuredPlayer {
  name: string
  status: string
  return: string | null
  /** Sakatlıkla kaçırması beklenen maç */
  missed?: number | null
  /** Takımın ortalama/Z toplamına katılmadı (uzun süreli sakatlık veya Out filtresi) */
  excluded?: boolean
}

export interface TeamSummary {
  TEAM: string
  RANK: number | null
  RECORD: string | null
  MANAGER: string | null
  PLAYERS: number
  INJURED: InjuredPlayer[]
  TOTAL_Z: number
  [key: string]: unknown
}

export interface TeamList {
  categories?: Cat[]
  league_id: string
  source: string | null
  injury_error: string | null
  unmatched: string[]
  items: TeamSummary[]
}

export interface MatchupCategory {
  name: string
  display_only: boolean
  winner: string | null
}

export interface MatchupTeam {
  team_key: string
  name: string
  stats: Record<string, string | null>
  wins: number
  ties: number
}

export interface Matchup {
  week: string | null
  status: string | null
  categories: MatchupCategory[]
  teams: MatchupTeam[]
}

export interface MatchupList {
  league_id: string
  week: string | null
  source: string | null
  items: Matchup[]
}

export interface PlayerHistoryPoint {
  date: string
  GP: number | null
  TOTAL_Z: number | null
  TOTAL_Z_L15: number | null
  [key: string]: unknown
}

export interface PlayerHistory {
  player_id: number
  name: string
  days: number
  items: PlayerHistoryPoint[]
}

export interface InjuryHistoryItem {
  date: string
  status: string
  type: string | null
  return_date: string | null
  note: string | null
}

export interface PlayerInjuryHistory {
  player_id: number
  days: number
  items: InjuryHistoryItem[]
}

/** NBA normal sezon takvimi: [tarih (ABD Doğu, YYYY-AA-GG), ev, deplasman, başlangıç UTC ('' olabilir)] */
export type ScheduleGame = [string, string, string, string]
export interface Schedule { season: string; games: ScheduleGame[] }

/** Takas karnesi: verilen oyuncu ve takastan sonraki toplamları */
export interface TradedPlayer { id: number | null; name: string; gp: number; team_games: number; totals: Record<string, number> }
export interface TradeSide { team_key: string; team_name: string; gives: TradedPlayer[] }
/** date: ABD Doğu günü (maç günleriyle aynı), at: takas anı UTC (eski yayın kayıtlarında yok) */
export interface TradeItem { date: string; at?: string | null; a: TradeSide; b: TradeSide }

// ---------- Maç kayıtları ----------
export interface GameLog {
  date: string
  opp: string
  home: boolean
  wl: 'W' | 'L' | null
  /** Takımı oynadı, oyuncu çıkmadı (istatistikler 0) */
  dnp?: boolean
  MIN: number | null
  PTS: number | null
  REB: number | null
  AST: number | null
  STL: number | null
  BLK: number | null
  FG3M: number | null
  FGM: number | null
  FGA: number | null
  FTM: number | null
  FTA: number | null
  TOV: number | null
}

export interface PlayerGames {
  player_id: number
  items: GameLog[]
}

/** Kutu skor satırı (GET /games): bir oyuncunun bir maçı */
export interface BoxPlayer extends Pick<GameLog, 'MIN' | 'PTS' | 'REB' | 'AST' | 'STL' | 'BLK' | 'FG3M' | 'FGM' | 'FGA' | 'FTM' | 'FTA' | 'TOV'> {
  id: number
  name: string
  /** Ev sahibi takımda mı */
  home: boolean
}
export interface BoxGame { home: string; away: string; home_score: number; away_score: number; players: BoxPlayer[] }
export interface BoxDay { date: string; games: BoxGame[] }
/** dates: sezonun biten maçı olan günleri (eskiden yeniye); days: istenen aralık */
export interface BoxDays { dates: string[]; days: BoxDay[] }

// ---------- Takas oylaması ----------
export type PollStatus = 'open' | 'passed' | 'rejected' | 'cancelled'
export type VoteChoice = 'approve' | 'veto'
/** side_a / side_b: o takım fazla kazanıyor */
export type VetoReason = 'side_a' | 'side_b' | 'balance' | 'injury' | 'tanking' | 'other'

export interface PollSide {
  team_key: string
  team_name: string
  gives: { id: number | null; name: string }[]
}

/** Kademeli geçme kuralı: kullanılan oy ≥ min_votes olan ilk kademe (büyükten küçüğe) */
export interface RuleTier { min_votes: number; approvals: number }

export interface VoteRule { rule: RuleTier[]; default: RuleTier[]; is_default: boolean }

export interface Poll {
  id: number
  league_id: string
  status: PollStatus
  team_a: PollSide
  team_b: PollSide
  /** Açıkken şu anki oy sayısıyla gereken onay; bitince kesin değer */
  required_approvals: number
  /** Oylamaya açılışta sabitlenen kural */
  approval_rule: RuleTier[]
  opens_at: string
  closes_at: string
  closed_at: string | null
  voter_count: number
  votes_cast: number
  my_vote: { vote: VoteChoice; veto_reason: VetoReason | null; reason: string | null } | null
  can_vote: boolean
  is_party: boolean
  /** Sadece oylama bitince */
  approvals: number | null
  vetoes: number | null
  votes: {
    team_key: string; team_name: string; display_name: string | null; vote: VoteChoice | null
    /** Seçilen veto sebebi (eski oylarda yok) ve serbest açıklama */
    veto_reason: VetoReason | null; reason: string | null
    /** Aynı ağdan (adresten) başka bir takım da oy verdi */
    same_network: boolean
  }[] | null
  /** Sadece yöneticiye: kim oy kullandı (ne oy verdiği değil) */
  turnout?: PollTurnout[] | null
  /** lib/vote.ts Snapshot (ayrıntıda) */
  snapshot?: unknown
}

/** Yöneticiye anlık sonuç: oylama şimdi bitse geçer mi (onay/veto sayısı yok) */
export interface PollCheck {
  poll_id: number
  /** Oylamanın kendi kuralıyla, şu ana kadarki oylarla */
  passes: boolean
  votes_cast: number
  voter_count: number
  /** Şu anki oy sayısıyla gereken onay */
  required_approvals: number
  checked_at: string
  /** Ligin şu anki kuralı oylamaya sabitlenenden farklı */
  league_rule_differs: boolean
  passes_league_rule: boolean | null
}

export interface PollTurnout {
  team_key: string; team_name: string; display_name: string | null; voted: boolean; voted_at: string | null
}

export interface VoterMe {
  league_id: string
  team_key: string
  team_name: string
  display_name: string
  polls: Poll[]
}

export interface Manager {
  team_key: string
  team_name: string
  display_name: string | null
  has_link: boolean
  link_created_at: string | null
  /** Link bir cihaza bağlandı (ilk açılış) */
  has_device: boolean
  device_bound_at: string | null
}

export interface ManagerSaved {
  team_key: string
  team_name: string
  display_name: string | null
  token: string | null
}
