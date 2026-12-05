"""Oynama oranı modeli (services/availability.py): kaçırma serileri, oranlar, kalan takvim."""
from datetime import date, timedelta

import pandas as pd
import pytest

from app.services import availability as av

START = date(2024, 10, 22)


def schedule(n=82, team=1):
    """Her 2 günde bir maç; her 10 maçta bir back-to-back (önceki maçtan 1 gün sonra)."""
    days, d = [], START
    for i in range(n):
        days.append(d)
        d += timedelta(days=1 if i % 10 == 8 else 2)
    return days


def team_logs(days, team=1):
    return pd.DataFrame({"TEAM_ID": team, "GAME_ID": range(len(days)), "GAME_DATE": [d.isoformat() for d in days]})


def player_logs(pid, days, team=1):
    return pd.DataFrame({"PLAYER_ID": pid, "TEAM_ID": team, "GAME_DATE": [d.isoformat() + "T00:00:00" for d in days]})


DAYS = schedule()
SCHED = av.team_schedules(team_logs(DAYS))
TYPES = av.game_types(DAYS, complete=True)


def observe(pid, played, complete=True, ongoing=False, sched=SCHED):
    return av.season_observations(player_logs(pid, played), sched, complete=complete, ongoing=ongoing)[pid]


def test_game_types():
    assert TYPES.count("end") == 15 and TYPES[-15:] == ["end"] * 15
    assert TYPES[9] == "b2b" and TYPES[8] == "other" and TYPES[0] == "other"


def test_serious_streak_ignored():
    # 20 maçlık seri (ciddi) yok sayılır: kalan maçların hepsinde oynadı -> oran %100
    played = DAYS[:20] + DAYS[40:]
    o = observe(1, played)
    assert o["serious"] == [20]
    assert o["obs"]["other"] == o["played"]["other"] and o["obs"]["b2b"] == o["played"]["b2b"]
    assert o["team_games"] == 82 and o["games"] == 62


def test_short_streak_and_b2b_rest_counted():
    # 5 maçlık seri sayılır (sakatlık riski); back-to-back 2. gecelerin hepsinde dinlendi
    b2b = {d for d, t in zip(DAYS, TYPES) if t == "b2b"}
    played = [d for i, d in enumerate(DAYS) if not (10 <= i < 15) and d not in b2b]
    o = observe(2, played)
    assert o["serious"] == [] and o["played"]["b2b"] == 0 and o["obs"]["b2b"] == len(b2b)
    assert o["obs"]["other"] - o["played"]["other"] == 5 - sum(1 for d in DAYS[10:15] if d in b2b)


def test_season_end_shutdown_counted_in_end_bucket():
    # Son 15 maçta başlayan kapatma 15+ olsa da sayılır; daha önce başlayan ciddi seri sayılmaz
    o = observe(3, DAYS[:70])
    assert o["obs"]["end"] == 15 and o["played"]["end"] == 3 and o["serious"] == []
    o2 = observe(4, DAYS[:60])  # 22 maçlık seri son 15'ten önce başladı -> ciddi, yok sayılır
    assert o2["obs"]["end"] == 0 and o2["serious"] == [22]


def test_current_season_ongoing_streak_and_leading_gap():
    sched = av.team_schedules(team_logs(DAYS[:20]))
    # Sezon başında 3 maç kaçırdı (sayılır), son 4 maçtır oynamıyor (devam eden seri: sayılmaz)
    o = observe(5, DAYS[3:16], complete=False, ongoing=True, sched=sched)
    assert sum(o["obs"].values()) == 16 and sum(o["played"].values()) == 13
    # Sezon başında 18 maç yok (henüz kadroda değil): yok sayılır ama ciddi listesine yazılmaz
    o2 = observe(6, DAYS[18:20], complete=False, ongoing=True, sched=sched)
    assert o2["serious"] == [] and sum(o2["obs"].values()) == 2


def test_trade_gap_belongs_to_new_team():
    days2 = [d + timedelta(days=0) for d in DAYS]
    sched = {**SCHED, **av.team_schedules(team_logs(days2, team=2))}
    logs = pd.concat([player_logs(7, DAYS[:30], team=1), player_logs(7, days2[33:], team=2)])
    o = av.season_observations(logs, sched, complete=True)[7]
    # 30 maç takım 1'de, takım 2'de 30. maçtan sonraki 52 maç (3'ü kaçırıldı)
    assert o["team_games"] == 30 + 52 and o["games"] == 30 + 49


def test_rates_shrink_and_current_weight():
    avg = {"b2b": 0.8, "other": 0.9, "end": 0.85}
    none = av._empty_obs()
    assert av.player_rates(none, None, avg, 0.2) == pytest.approx(avg)
    past = observe(8, DAYS)  # her maçta oynadı
    r = av.player_rates(past, None, avg, 0.2)
    assert 0.95 < r["other"] < 1 and r["end"] > 0.9
    # Bu sezon 16 'other' maçın 8'ini oynadı: oran geçmişle bu sezon arasında
    cur = av._empty_obs()
    cur["obs"]["other"], cur["played"]["other"] = 16, 8
    r2 = av.player_rates(past, cur, avg, 0.2)
    assert 0.5 < r2["other"] < r["other"]


def test_expected_games_with_injury_and_types():
    rates = {"b2b": 0.5, "other": 1.0, "end": 0.8}
    types = ["other", "b2b", "other", "end"]
    assert av.expected_games(types, 0, rates) == pytest.approx(3.3)
    assert av.expected_games(types, 1.5, rates) == pytest.approx(0.5 * 0.5 + 1 + 0.8)
    full = schedule(10)
    assert av.remaining_types(full, set(full[:7]), full[7]) == ["end", "end", "end"]
    assert av.fallback_types(20) == ["other"] * 5 + ["end"] * 15


def test_players_endpoint_uses_history(client, monkeypatch):
    """Maç kayıtları varken GP_ROS ve döküm sütunları modelden gelir."""
    from app.sources import nba_stats
    from tests.conftest import PG

    team_ids = sorted(PG["TEAM_ID"].unique())
    past_days = schedule()
    cur_days = schedule(20)
    cur_days = [date(2026, 10, 21) + (d - START) for d in cur_days]

    def tl(season):
        days = cur_days if season.startswith("2026") else past_days
        return pd.concat([team_logs(days, t) for t in team_ids])

    def pl(season):
        days = cur_days if season.startswith("2026") else past_days
        return pd.concat([player_logs(int(p), days, int(t)) for p, t in zip(PG["PLAYER_ID"], PG["TEAM_ID"])])

    def sched(season):
        full = [date(2026, 10, 21) + (d - START) for d in schedule()]
        return pd.concat([team_logs(full, t) for t in team_ids])

    monkeypatch.setattr(nba_stats, "team_game_logs", tl)
    monkeypatch.setattr(nba_stats, "player_game_logs", pl)
    monkeypatch.setattr(nba_stats, "player_box_scores", pl)  # bu sezonun maçları kutu skorlardan okunur
    monkeypatch.setattr(nba_stats, "season_schedule", sched)
    monkeypatch.setattr(av, "date", type("D", (), {"today": staticmethod(lambda: date(2026, 11, 30))}))
    items = {p["PLAYER_NAME"]: p for p in client.get("/api/v1/players", params={"min_minutes": 0}).json()["items"]}
    healthy = items["Player0 Name"]
    assert healthy["AV_HIST_TEAM_GP"] == 164 and healthy["AV_HIST_GP"] == 164 and healthy["AV_SERIOUS_N"] == 0
    assert healthy["AVAILABILITY"] > 0.9 and healthy["GP_ROS"] > 0
    # Player1: Out, dönüş 2099 -> kalan maçların hepsini kaçırır
    assert items["Player1 Name"]["GP_ROS"] == 0
    # Dönüşe kalan maç takvimden: 2099'a kadar takımın kalan bütün maçları; sağlamda ve tarihsiz sakatta yok
    assert items["Player1 Name"]["INJ_GAMES_LEFT"] > 0
    assert healthy["INJ_GAMES_LEFT"] is None and items["Player2 Name"]["INJ_GAMES_LEFT"] is None


def test_games_until_return():
    days = [date(2026, 12, d) for d in (1, 3, 4, 6, 8, 10)]
    played = {date(2026, 12, 1)}
    assert av.games_until_return(days, played, date(2026, 12, 3), "2026-12-08") == 3  # 3, 4, 6 (8'inde döner)
    assert av.games_until_return(days, played, date(2026, 12, 3), "2026-12-03T00:00Z") == 0
    assert av.games_until_return(days, played, date(2026, 12, 3), None) is None
    assert av.games_until_return(days, played, date(2026, 12, 3), "belirsiz") is None
