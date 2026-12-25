"""Tablolar. Şema değişince: alembic revision --autogenerate -m "açıklama" ve alembic upgrade head."""
from datetime import date, datetime

from sqlalchemy import JSON, BigInteger, Date, DateTime, Float, ForeignKey, Integer, String, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

# PostgreSQL'de JSONB, testlerde (SQLite) JSON
JSONType = JSON().with_variant(JSONB(), "postgresql")


class Base(DeclarativeBase):
    pass


class League(Base):
    """Yahoo ligi."""
    __tablename__ = "leagues"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)  # Yahoo lig ID
    name: Mapped[str | None] = mapped_column(String(200))
    my_team_id: Mapped[str | None] = mapped_column(String(32))
    my_team_name: Mapped[str | None] = mapped_column(String(200))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class FantasyTeam(Base):
    """Ligdeki fantazi takım. İsim değişebilir; kimlik (league_id, yahoo_team_id)."""
    __tablename__ = "fantasy_teams"
    __table_args__ = (UniqueConstraint("league_id", "yahoo_team_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    league_id: Mapped[str] = mapped_column(ForeignKey("leagues.id", ondelete="CASCADE"), index=True)
    yahoo_team_id: Mapped[str] = mapped_column(String(64))
    name: Mapped[str] = mapped_column(String(200))
    manager: Mapped[str | None] = mapped_column(String(200))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class TeamSnapshot(Base):
    """Takımın günlük durumu: sıralama, kayıt, kadro ve kategori toplamları."""
    __tablename__ = "team_snapshots"

    team_id: Mapped[int] = mapped_column(ForeignKey("fantasy_teams.id", ondelete="CASCADE"), primary_key=True)
    snapshot_date: Mapped[date] = mapped_column(Date, primary_key=True)
    rank: Mapped[int | None] = mapped_column(Integer)
    record: Mapped[str | None] = mapped_column(String(32))
    players: Mapped[list] = mapped_column(JSONType)          # Yahoo'daki oyuncu adları
    totals: Mapped[dict | None] = mapped_column(JSONType)    # /teams satırı (PTS, PTS_Z, PTS_RANK, TOTAL_Z ...)


class Player(Base):
    """NBA oyuncusu (id = NBA PLAYER_ID)."""
    __tablename__ = "players"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    name: Mapped[str] = mapped_column(String(200), index=True)
    team_abbreviation: Mapped[str | None] = mapped_column(String(8))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class PlayerDailyStat(Base):
    """Oyuncunun o günkü sezon istatistikleri ve hesaplanan değerleri. Tam satır `data` içinde."""
    __tablename__ = "player_daily_stats"

    player_id: Mapped[int] = mapped_column(ForeignKey("players.id", ondelete="CASCADE"), primary_key=True)
    stat_date: Mapped[date] = mapped_column(Date, primary_key=True, index=True)
    season: Mapped[str] = mapped_column(String(8))
    gp: Mapped[int | None] = mapped_column(Integer)
    min: Mapped[float | None] = mapped_column(Float)
    pts: Mapped[float | None] = mapped_column(Float)
    reb: Mapped[float | None] = mapped_column(Float)
    ast: Mapped[float | None] = mapped_column(Float)
    stl: Mapped[float | None] = mapped_column(Float)
    blk: Mapped[float | None] = mapped_column(Float)
    fg3m: Mapped[float | None] = mapped_column(Float)
    fg_pct: Mapped[float | None] = mapped_column(Float)
    ft_pct: Mapped[float | None] = mapped_column(Float)
    tov: Mapped[float | None] = mapped_column(Float)
    total_z: Mapped[float | None] = mapped_column(Float)
    total_z_l15: Mapped[float | None] = mapped_column(Float)
    gp_ros: Mapped[float | None] = mapped_column(Float)
    data: Mapped[dict] = mapped_column(JSONType)


class InjuryReport(Base):
    """O gün raporda görünen sakatlık (oyuncu başına günde bir satır)."""
    __tablename__ = "injury_reports"
    __table_args__ = (UniqueConstraint("player_name", "report_date"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    player_name: Mapped[str] = mapped_column(String(200))
    player_id: Mapped[int | None] = mapped_column(ForeignKey("players.id", ondelete="SET NULL"), index=True)
    report_date: Mapped[date] = mapped_column(Date, index=True)
    status: Mapped[str] = mapped_column(String(64))
    injury_type: Mapped[str | None] = mapped_column(String(100))
    return_date: Mapped[str | None] = mapped_column(String(32))
    note: Mapped[str | None] = mapped_column(String(500))


class Matchup(Base):
    """Haftalık eşleşme; hafta sürerken güncellenir, hafta bitince son hali kalır."""
    __tablename__ = "matchups"
    __table_args__ = (UniqueConstraint("league_id", "week", "team_a_key", "team_b_key"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    league_id: Mapped[str] = mapped_column(ForeignKey("leagues.id", ondelete="CASCADE"), index=True)
    week: Mapped[int] = mapped_column(Integer)
    team_a_key: Mapped[str] = mapped_column(String(64))
    team_b_key: Mapped[str] = mapped_column(String(64))
    status: Mapped[str | None] = mapped_column(String(32))
    data: Mapped[dict] = mapped_column(JSONType)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class PublishedData(Base):
    """Yayındaki site için hazır veri (bilgisayardaki panel yazar, buluttaki site okur)."""
    __tablename__ = "published_data"

    league_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    key: Mapped[str] = mapped_column(String(64), primary_key=True)  # players, rosters, matchups:week:5 ...
    content_hash: Mapped[str] = mapped_column(String(64))
    data: Mapped[dict | list] = mapped_column(JSONType)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class LeagueRequest(Base):
    """Yayındaki sitede ziyaretçinin ID ile açtığı lig. Site yazar, bilgisayardaki yayıncı işler:
    lig herkese açıksa (Yahoo girişiyle görülebiliyorsa) yayına gönderir, değilse hata yazar."""
    __tablename__ = "league_requests"

    league_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    status: Mapped[str] = mapped_column(String(16))  # pending | ready | error
    error: Mapped[str | None] = mapped_column(String(300))
    requested_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())  # son açılış
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class LeagueRefresh(Base):
    """Sitedeki "Güncelle" düğmesi: yayındaki ligin kadro ve eşleşmelerini yeniden okuma isteği. Site yazar, yayıncı işler."""
    __tablename__ = "league_refreshes"

    league_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    status: Mapped[str] = mapped_column(String(16), server_default="idle")  # idle | pending | error
    error: Mapped[str | None] = mapped_column(String(300))
    requested_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))   # son isteğin bittiği an (hata dahil)
    refreshed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # Yahoo'dan son başarılı okuma


class PublisherStatus(Base):
    """Yayıncının (bilgisayardaki panel) açık olduğu bilgisi; tek satır, dakikada bir güncellenir."""
    __tablename__ = "publisher_status"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class LeagueManager(Base):
    """Takas oylaması için takım yöneticisinin kişisel linki. Anahtarın kendisi saklanmaz, SHA-256 özeti saklanır."""
    __tablename__ = "league_managers"
    __table_args__ = (UniqueConstraint("league_id", "team_key"), UniqueConstraint("league_id", "device_hash"))

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    league_id: Mapped[str] = mapped_column(String(32), index=True)
    team_key: Mapped[str] = mapped_column(String(64))          # Yahoo takım no (ör. "3")
    team_name: Mapped[str] = mapped_column(String(200))
    display_name: Mapped[str | None] = mapped_column(String(100))  # linki açan kişiye gösterilen ad
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    # Link ilk açıldığı cihaza bağlanır; bir cihaz ligde tek takıma bağlı olabilir (yönetici sıfırlayabilir)
    device_hash: Mapped[str | None] = mapped_column(String(64))
    device_bound_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class TradePoll(Base):
    """Takas oylaması. Seçmenler açılışta sabitlenir (takasın iki tarafı hariç ligdeki takımlar)."""
    __tablename__ = "trade_polls"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    league_id: Mapped[str] = mapped_column(String(32), index=True)
    team_a: Mapped[str] = mapped_column(String(64))
    team_a_name: Mapped[str] = mapped_column(String(200))
    team_b: Mapped[str] = mapped_column(String(64))
    team_b_name: Mapped[str] = mapped_column(String(200))
    players_a: Mapped[list] = mapped_column(JSONType)   # A'nın verdiği oyuncular [{id, name}]
    players_b: Mapped[list] = mapped_column(JSONType)
    voters: Mapped[list] = mapped_column(JSONType)      # [{team_key, team_name}]
    snapshot: Mapped[dict] = mapped_column(JSONType)    # açılış anındaki istatistikler, maçlar, sakatlıklar
    required_approvals: Mapped[int] = mapped_column(Integer)  # bitince: kullanılan oy sayısına göre gereken onay
    approval_rule: Mapped[list | None] = mapped_column(JSONType)  # açılışta sabitlenen kademeli kural; eski oylamalarda yok
    status: Mapped[str] = mapped_column(String(16), index=True)  # open | passed | rejected | cancelled
    opens_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    closes_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class PollVote(Base):
    """Tek oy: takım başına oylamada bir satır, değiştirilmez."""
    __tablename__ = "poll_votes"

    poll_id: Mapped[int] = mapped_column(ForeignKey("trade_polls.id", ondelete="CASCADE"), primary_key=True)
    team_key: Mapped[str] = mapped_column(String(64), primary_key=True)
    vote: Mapped[str] = mapped_column(String(8))        # approve | veto
    reason: Mapped[str | None] = mapped_column(String(300))
    device_hash: Mapped[str | None] = mapped_column(String(64))
    ip_hash: Mapped[str | None] = mapped_column(String(64))  # HMAC; adres saklanmaz, sadece aynı ağ karşılaştırılır
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class VoteSetting(Base):
    """Ligin oylama ayarları (yönetim sayfasından). Kayıt yoksa config.VOTE_DEFAULT_RULE."""
    __tablename__ = "vote_settings"

    league_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    approval_rule: Mapped[list] = mapped_column(JSONType)  # [{min_votes, approvals}], min_votes büyükten küçüğe
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class TelegramLink(Base):
    """Takım yöneticisinin Telegram sohbeti. Bağlama kodu tek kullanımlıktır, sadece özeti saklanır."""
    __tablename__ = "telegram_links"

    league_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    team_key: Mapped[str] = mapped_column(String(64), primary_key=True)
    chat_id: Mapped[int | None] = mapped_column(BigInteger)
    linked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    code_hash: Mapped[str | None] = mapped_column(String(64), unique=True)
    code_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class NotifyState(Base):
    """Bildirim durumu: gönderilenler (tekrar gitmesin), son sakatlık durumu, bot adı (services/notify.py)."""
    __tablename__ = "notify_state"

    key: Mapped[str] = mapped_column(String(120), primary_key=True)
    value: Mapped[dict | list | str | int | bool] = mapped_column(JSONType)
