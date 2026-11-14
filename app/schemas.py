"""/api/v1 yanıt modelleri (OpenAPI dokümanı /api/docs'ta bunlardan üretilir).

İstatistik alanları NBA kısaltmalarıyla büyük harf tutulur (PTS, REB, TOTAL_Z ...).
Oyuncu ve takım modelleri ek alanlara izin verir: hesaplanan tüm sütunlar yanıtta yer alır.
"""
from pydantic import BaseModel, ConfigDict, Field


class SourceStatus(BaseModel):
    available: bool
    error: str | None = None


class Health(BaseModel):
    status: str = "ok"
    season: str
    default_league_id: str | None = None
    yahoo_api: SourceStatus
    injuries_error: str | None = None


class AppConfig(BaseModel):
    season: str
    default_league_id: str | None = None
    categories: list[str]
    min_minutes: float


class League(BaseModel):
    id: str
    name: str
    my_team_id: str | None = None
    my_team_name: str | None = None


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
    rosters_error: str | None = Field(None, description="Kadrolar alınamadıysa sebebi; oyuncular yine döner, hepsi 'Free Agent' görünür.")
    total: int = Field(description="Filtrelerden sonraki toplam oyuncu sayısı")
    count: int = Field(description="Bu sayfadaki oyuncu sayısı")
    items: list[Player]


class InjuredPlayer(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    name: str
    status: str
    return_date: str | None = Field(None, alias="return")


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
