"""/api/v1 yanıt modelleri (OpenAPI dokümanı /api/docs'ta bunlardan üretilir).

İstatistik alanları NBA kısaltmalarıyla büyük harf tutulur (PTS, REB, TOTAL_Z ...).
Oyuncu ve takım modelleri ek alanlara izin verir: hesaplanan tüm sütunlar yanıtta yer alır.
"""
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.config import VOTE_DURATION_MAX_HOURS, VOTE_DURATION_MIN_HOURS


class SourceStatus(BaseModel):
    available: bool
    error: str | None = None


class DatabaseStatus(BaseModel):
    configured: bool = Field(description=".env içinde DATABASE_URL var mı")
    available: bool
    error: str | None = None
    last_snapshot: str | None = Field(None, description="Son kayıt tarihi (YYYY-MM-DD)")


class Health(BaseModel):
    status: str = "ok"
    season: str
    default_league_id: str | None = None
    yahoo_api: SourceStatus
    injuries_error: str | None = None
    database: DatabaseStatus


class AppConfig(BaseModel):
    season: str
    default_league_id: str | None = None
    categories: list[str]
    min_minutes: float
    public: bool = Field(False, description="Yayın modu: tek lig, şifresiz, veri yayından")
    vote_league_ids: list[str] = Field(default_factory=list, description="Takas oylaması açık ligler")


class League(BaseModel):
    id: str
    name: str
    my_team_id: str | None = None
    my_team_name: str | None = None
    featured: bool = False  # yayındaki sitede: yayıncının ligi (menüde herkese görünür)


class LeagueList(BaseModel):
    items: list[League]


class Player(BaseModel):
    model_config = ConfigDict(extra="allow")

    PLAYER_ID: int
    PLAYER_NAME: str
    TEAM_ABBREVIATION: str | None = None
    FANTASY_TEAM: str
    INJ_STATUS: str = ""
    TOTAL_Z: float


class RosterSlots(BaseModel):
    active: int = Field(description="Aktif kadro yeri: başlangıç slotları + yedek (BN)")
    il: int = Field(description="IL / IL+ yeri (sadece ligin izin verdiği sakatlık durumundaki oyuncular)")
    positions: list[str] = Field(description="Yahoo lig ayarındaki kadro yerleri (ör. PG, SG, G, ..., BN, IL)")
    il_statuses: list[str] = Field(default_factory=list, description="IL'e konabilen durumlar (lig ayarı; okunamadıysa boş)")


class PlayerList(BaseModel):
    league_id: str | None = None
    categories: list[str] = Field(default_factory=list, description="Ligin puanlanan kategorileri (TOTAL_Z bunlarla)")
    roster_slots: RosterSlots | None = Field(None, description="Ligin kadro yerleri (Yahoo lig ayarları); okunamadıysa yok")
    rosters_error: str | None = Field(None, description="Kadrolar alınamadıysa sebebi; oyuncular yine döner, hepsi 'Free Agent' görünür.")
    total: int = Field(description="Filtrelerden sonraki toplam oyuncu sayısı")
    count: int = Field(description="Bu sayfadaki oyuncu sayısı")
    items: list[Player]


class InjuredPlayer(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    name: str
    status: str
    return_date: str | None = Field(None, alias="return")
    missed: float | None = Field(None, description="Sakatlıkla kaçırması beklenen maç")
    excluded: bool = Field(False, description="Takımın ortalama/Z toplamına katılmadı")


class TeamSummary(BaseModel):
    model_config = ConfigDict(extra="allow")

    TEAM: str
    RANK: int | None = None
    RECORD: str | None = None
    MANAGER: str | None = None
    PLAYERS: int
    INJURED: list[InjuredPlayer]
    TOTAL_Z: float


class TeamList(BaseModel):
    league_id: str
    categories: list[str] = Field(default_factory=list, description="Ligin puanlanan kategorileri")
    source: str | None = None
    injury_error: str | None = None
    unmatched: list[str] = Field(description="NBA verisinde eşleşmeyen kadro oyuncuları: 'İsim (Takım)'")
    items: list[TeamSummary]


class RosterTeam(BaseModel):
    name: str
    team_id: str | None = None
    rank: int | None = None
    record: str | None = None
    manager: str | None = None
    players: list[str]


class RosterList(BaseModel):
    league_id: str
    source: str | None = None
    items: list[RosterTeam]


class MatchupCategory(BaseModel):
    name: str | None = None
    display_only: bool = False
    winner: str | None = Field(None, description="Kazanan team_key, 'TIE' veya henüz yoksa null")


class MatchupTeam(BaseModel):
    team_key: str | None = None
    name: str | None = None
    stats: dict[str, str | None]
    wins: int
    ties: int


class Matchup(BaseModel):
    week: str | None = None
    status: str | None = None
    categories: list[MatchupCategory]
    teams: list[MatchupTeam]


class MatchupList(BaseModel):
    league_id: str
    week: str | None = None
    source: str | None = None
    items: list[Matchup]


# ---------- Geçmiş (veritabanı) ----------
class PlayerHistoryPoint(BaseModel):
    model_config = ConfigDict(extra="allow")

    date: str
    GP: int | None = None
    TOTAL_Z: float | None = None


class PlayerHistory(BaseModel):
    player_id: int
    name: str
    days: int
    items: list[PlayerHistoryPoint]


class InjuryHistoryItem(BaseModel):
    date: str
    status: str
    type: str | None = None
    return_date: str | None = None
    note: str | None = None


class PlayerInjuryHistory(BaseModel):
    player_id: int
    days: int
    items: list[InjuryHistoryItem]


class TeamHistoryPoint(BaseModel):
    date: str
    team: str
    team_id: str
    rank: int | None = None
    record: str | None = None
    players: int
    TOTAL_Z: float | None = None


class LeagueHistory(BaseModel):
    league_id: str
    days: int
    items: list[TeamHistoryPoint]


class MatchupWeek(BaseModel):
    week: str
    matchups: list[Matchup]


class MatchupHistory(BaseModel):
    league_id: str
    items: list[MatchupWeek]


class LeagueRequestIn(BaseModel):
    league_id: str = Field(pattern=r"^\d{1,12}$", description="Yahoo lig ID")


class LeagueRequestStatus(BaseModel):
    league_id: str
    status: Literal["ready", "pending", "error", "none"]
    error: str | None = None
    queue: int | None = Field(None, description="Bekleyenler arasında sıra (1 = sıradaki)")


class LeagueRefreshStatus(BaseModel):
    league_id: str
    status: Literal["idle", "pending", "error"]
    error: str | None = None
    refreshed_at: str | None = Field(None, description="Ligin Yahoo'dan son okunduğu an (ISO 8601)")
    retry_in: int = Field(0, description="Yeniden güncellenebilmesine kalan saniye")
    publisher_online: bool = Field(description="Veriyi gönderen bilgisayar açık mı")


# ---------- Maç kayıtları ----------
class GameLog(BaseModel):
    date: str = Field(description="Maç tarihi (YYYY-MM-DD)")
    opp: str = Field(description="Rakip takım kısaltması")
    home: bool = Field(description="Ev sahibi mi")
    wl: str | None = Field(None, description="W / L")
    dnp: bool = Field(False, description="Takımı oynadı, oyuncu çıkmadı (istatistikler 0)")
    MIN: float | None = None
    PTS: float | None = None
    REB: float | None = None
    AST: float | None = None
    STL: float | None = None
    BLK: float | None = None
    FG3M: float | None = None
    FGM: float | None = None
    FGA: float | None = None
    FTM: float | None = None
    FTA: float | None = None
    TOV: float | None = None


class PlayerGames(BaseModel):
    player_id: int
    items: list[GameLog] = Field(description="Yeniden eskiye")


class BoxPlayer(BaseModel):
    id: int
    name: str
    home: bool = Field(description="Ev sahibi takımda mı")
    MIN: float | None = None
    PTS: float | None = None
    REB: float | None = None
    AST: float | None = None
    STL: float | None = None
    BLK: float | None = None
    FG3M: float | None = None
    FGM: float | None = None
    FGA: float | None = None
    FTM: float | None = None
    FTA: float | None = None
    TOV: float | None = None


class BoxGame(BaseModel):
    home: str
    away: str
    home_score: int
    away_score: int
    players: list[BoxPlayer] = Field(description="İki takım, süreye göre")


class BoxDay(BaseModel):
    date: str
    games: list[BoxGame]


class BoxDays(BaseModel):
    dates: list[str] = Field(description="Sezonun biten maçı olan günleri, eskiden yeniye (ABD Doğu)")
    days: list[BoxDay] = Field(description="İstenen aralık; aralık verilmezse son maç günü")


# ---------- Takas oylaması ----------
class PollPlayer(BaseModel):
    id: int | None = None
    name: str


class PollSide(BaseModel):
    team_key: str
    team_name: str
    gives: list[PollPlayer]


class PollVoteOut(BaseModel):
    team_key: str
    team_name: str
    display_name: str | None = Field(None, description="Yöneticinin görünen adı")
    same_network: bool = Field(False, description="Aynı ağdan (adresten) başka bir takım da oy verdi")
    vote: Literal["approve", "veto"] | None = Field(None, description="None: oy vermedi")
    veto_reason: str | None = Field(None, description="Seçilen veto sebebi (VetoReason); eski oylarda yok")
    reason: str | None = Field(None, description="Serbest açıklama")


class PollTurnout(BaseModel):
    team_key: str
    team_name: str
    display_name: str | None = None
    voted: bool
    voted_at: datetime | None = None


class MyVote(BaseModel):
    vote: Literal["approve", "veto"]
    veto_reason: str | None = None
    reason: str | None = None


class RuleTier(BaseModel):
    min_votes: int = Field(ge=0, description="Kullanılan oy en az bu kadarsa")
    approvals: int = Field(ge=1, description="Gereken onay")


class VoteRule(BaseModel):
    rule: list[RuleTier] = Field(description="Kademeler, min_votes büyükten küçüğe")
    default: list[RuleTier]
    is_default: bool


class VoteRuleIn(BaseModel):
    league_id: str = Field(pattern=r"^\d+$")
    rule: list[RuleTier] | None = Field(None, max_length=10, description="None: varsayılana dön")


class Poll(BaseModel):
    id: int
    league_id: str
    status: Literal["open", "passed", "rejected", "cancelled"]
    team_a: PollSide
    team_b: PollSide
    required_approvals: int = Field(description="Açıkken şu anki oy sayısıyla, bitince kesin gereken onay")
    approval_rule: list[RuleTier] = Field(default_factory=list, description="Oylamaya sabitlenen kademeli kural")
    opens_at: datetime
    closes_at: datetime
    closed_at: datetime | None = None
    voter_count: int
    votes_cast: int
    my_vote: MyVote | None = None
    can_vote: bool = False
    is_party: bool = False
    approvals: int | None = Field(None, description="Sadece oylama bitince")
    vetoes: int | None = Field(None, description="Sadece oylama bitince")
    votes: list[PollVoteOut] | None = Field(None, description="Sadece oylama bitince: kimin ne oy verdiği")
    turnout: list[PollTurnout] | None = Field(None, description="Sadece yöneticiye: kim oy kullandı (ne oy verdiği değil)")
    snapshot: dict | None = Field(None, description="Açılış anındaki istatistikler, maçlar ve sakatlıklar")


class PollCheck(BaseModel):
    """Yöneticiye anlık sonuç: oylama şimdi bitse geçer mi (onay/veto sayısı yok)."""
    poll_id: int
    passes: bool = Field(description="Oylamanın kendi kuralıyla, şu ana kadar kullanılan oylarla")
    votes_cast: int
    voter_count: int
    required_approvals: int = Field(description="Şu anki oy sayısıyla gereken onay")
    checked_at: datetime
    league_rule_differs: bool = Field(False, description="Ligin şu anki kuralı oylamaya sabitlenenden farklı")
    passes_league_rule: bool | None = Field(None, description="Farklıysa: ligin şu anki kuralıyla geçer mi")


class PollList(BaseModel):
    items: list[Poll]


class VoterMe(BaseModel):
    league_id: str
    team_key: str
    team_name: str
    display_name: str
    polls: list[Poll]


class Schedule(BaseModel):
    season: str
    games: list[tuple[str, str, str, str]] = Field(description="[tarih, ev, deplasman, başlangıç UTC]")


class TradedPlayer(BaseModel):
    id: int | None = None
    name: str
    gp: int = Field(description="Takastan sonra oynadığı maç")
    team_games: int = Field(description="Takastan sonra NBA takımının oynadığı maç")
    totals: dict[str, float]


class TradeSide(BaseModel):
    team_key: str
    team_name: str
    gives: list[TradedPlayer]


class TradeItem(BaseModel):
    date: str = Field(description="Takas günü (ABD Doğu)")
    at: str | None = Field(None, description="Takas anı (UTC); eski yayın kayıtlarında yok")
    a: TradeSide
    b: TradeSide


class TradeReport(BaseModel):
    league_id: str
    items: list[TradeItem]


class VoteIn(BaseModel):
    vote: Literal["approve", "veto"]
    veto_reason: Literal["side_a", "side_b", "balance", "injury", "tanking", "other"] | None = Field(
        None, description="Vetoda zorunlu: A/B tarafı fazla kazanıyor, lig dengesi, sakatlık riski, takım sezonu bıraktı, "
                          "diğer (reason da zorunlu)")
    reason: str | None = Field(None, max_length=280)


class PollIn(BaseModel):
    league_id: str = Field(pattern=r"^\d+$")
    team_a: str = Field(max_length=64)
    team_b: str = Field(max_length=64)
    players_a: list[PollPlayer] = Field(min_length=1, max_length=4)
    players_b: list[PollPlayer] = Field(min_length=1, max_length=4)
    snapshot: dict = Field(default_factory=dict)
    duration_hours: float = Field(24, ge=VOTE_DURATION_MIN_HOURS, le=VOTE_DURATION_MAX_HOURS,
                                  description="Oylama süresi (saat)")


class Manager(BaseModel):
    team_key: str
    team_name: str
    display_name: str | None = None
    has_link: bool
    link_created_at: datetime | None = None
    has_device: bool = Field(False, description="Link bir cihaza bağlandı (ilk açılış)")
    device_bound_at: datetime | None = None


class ManagerList(BaseModel):
    items: list[Manager]


class ManagerIn(BaseModel):
    league_id: str = Field(pattern=r"^\d+$")
    team_key: str = Field(max_length=64)
    display_name: str | None = Field(None, max_length=100)
    rotate: bool = Field(False, description="Yeni link üret (eskisi geçersiz olur, cihaz bağı da kalkar)")
    reset_device: bool = Field(False, description="Cihaz bağını kaldır: link açıldığı ilk cihaza yeniden bağlanır")


class ManagerSaved(BaseModel):
    team_key: str
    team_name: str
    display_name: str | None = None
    token: str | None = Field(None, description="Sadece yeni link üretildiğinde, bir kez")
