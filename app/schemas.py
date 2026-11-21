"""/api/v1 yanıt modelleri (OpenAPI dokümanı /api/docs'ta bunlardan üretilir).

İstatistik alanları NBA kısaltmalarıyla büyük harf tutulur (PTS, REB, TOTAL_Z ...).
Oyuncu ve takım modelleri ek alanlara izin verir: hesaplanan tüm sütunlar yanıtta yer alır.
"""
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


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


class PlayerList(BaseModel):
    league_id: str | None = None
    categories: list[str] = Field(default_factory=list, description="Ligin puanlanan kategorileri (TOTAL_Z bunlarla)")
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
    exclude_injured: bool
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
