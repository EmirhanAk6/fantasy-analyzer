"""Oynama oranı: oyuncunun kalan maçların kaçında oynayacağı.

Son 2 sezon + bu sezonun maç kayıtlarından, oyuncunun takımının oynayıp oyuncunun oynamadığı ardışık maçlar (seriler) bulunur:
- SERIOUS_STREAK+ maçlık seri = ciddi sakatlık → yok sayılır (ne kaçırma ne gözlenen maç).
- Daha kısa seriler (sakatlık riski) ve tek maçlık kaçırmalar (dinlenme) sayılır.
- Bu sezon şu an devam eden seri sayılmaz (dönüşe kadarki maçlar ESPN tahminiyle düşülür).
Üç oran: back-to-back 2. gece ("b2b"), sezonun son END_GAMES maçı ("end", sadece geçmiş sezonlar), diğer maçlar ("other").
Kalan takvim maç maç dolaşılır, her maça türünün oranı uygulanır; toplam = beklenen maç (GP_ROS).
"""
import threading
from datetime import date, timedelta

import pandas as pd

from app.config import (
    AVAIL_CURRENT_K,
    AVAIL_END_GAMES,
    AVAIL_HISTORY_CACHE_SECONDS,
    AVAIL_PRIOR_GAMES,
    AVAIL_SERIOUS_STREAK,
    STATS_CACHE_SECONDS,
)
from app.services.cache import TTLCache
from app.services.season import previous_season
from app.services import game_logs
from app.sources import nba_stats

BUCKETS = ("b2b", "other", "end")
_history_cache = TTLCache(AVAIL_HISTORY_CACHE_SECONDS)   # geçmiş sezon gözlemleri + takvim
_current_cache = TTLCache(STATS_CACHE_SECONDS)
_lock = threading.Lock()


# ---------- Saf hesaplar ----------

def to_dates(values):
    """'2025-10-22T00:00:00', '2025-10-22T00:00:00Z' ... -> date."""
    return pd.to_datetime(pd.Series(values).astype(str).str[:10]).dt.date


def team_schedules(team_logs):
    """{TEAM_ID: [tarih, ...] sıralı}. team_logs: TEAM_ID, GAME_DATE."""
    df = team_logs.assign(D=to_dates(team_logs["GAME_DATE"]).values)
    return {int(t): sorted(set(g["D"])) for t, g in df.groupby("TEAM_ID")}


def game_types(dates, complete):
    """Takımın maçlarının türü (dates sıralı): sezonun son END_GAMES maçı 'end' (sadece complete=True, sezon bitmişse
    ya da dates tüm takvimse), önceki maç bir gün önceyse 'b2b', değilse 'other'."""
    n = len(dates)
    types = []
    for i, d in enumerate(dates):
        if complete and i >= n - AVAIL_END_GAMES:
            types.append("end")
        elif i > 0 and d - dates[i - 1] == timedelta(days=1):
            types.append("b2b")
        else:
            types.append("other")
    return types


def _empty_obs():
    return {
        "played": dict.fromkeys(BUCKETS, 0), "obs": dict.fromkeys(BUCKETS, 0),
        "team_games": 0, "games": 0, "serious": [],
    }


def season_observations(player_logs, schedules, complete, ongoing=False):
    """Oyuncu başına bir sezonun gözlemleri: {PLAYER_ID: {played: {tür: n}, obs: {tür: n}, team_games, games, serious: [uzunluk]}}.

    complete: sezon bitti mi (son END_GAMES maç 'end' sayılır). ongoing: bu sezon (sondaki devam eden seri sayılmaz).
    player_logs: PLAYER_ID, TEAM_ID, GAME_DATE. schedules: team_schedules() (o sezon oynanmış maçlar).
    Takas: her takımdaki dönem ayrı; takımlar arasındaki boşluk yeni takımın dönemine yazılır.
    """
    types = {t: dict(zip(ds, game_types(ds, complete))) for t, ds in schedules.items()}
    logs = player_logs.assign(D=to_dates(player_logs["GAME_DATE"]).values).sort_values("D")
    out = {}
    for pid, g in logs.groupby("PLAYER_ID"):
        apps = list(zip(g["D"], g["TEAM_ID"].astype(int)))
        # Dönemler: aynı takımda art arda oynanan maçlar
        stints = []
        for d, t in apps:
            if stints and stints[-1][0] == t:
                stints[-1][1].append(d)
            else:
                stints.append((t, [d]))
        obs = _empty_obs()
        for k, (team, days) in enumerate(stints):
            sched = schedules.get(team, [])
            if not sched:
                continue
            last_stint = k == len(stints) - 1
            start = sched[0] if k == 0 else next((d for d in sched if d > stints[k - 1][1][-1]), days[0])
            end = sched[-1] if last_stint else days[-1]
            seq = [d for d in sched if start <= d <= end]
            played = set(days)
            _count_sequence(obs, seq, played, types[team], first=k == 0, last=last_stint, complete=complete, ongoing=ongoing)
        out[int(pid)] = obs
    return out


def _count_sequence(obs, seq, played, types, first, last, complete, ongoing):
    """Bir dönemin maçlarını kaçırma serilerine göre sayar (obs'u günceller)."""
    obs["team_games"] += len(seq)
    i, n = 0, len(seq)
    while i < n:
        d = seq[i]
        if d in played:
            obs["obs"][types[d]] += 1
            obs["played"][types[d]] += 1
            obs["games"] += 1
            i += 1
            continue
        j = i
        while j < n and seq[j] not in played:
            j += 1
        run = seq[i:j]
        trailing = last and j == n
        leading = first and i == 0
        if ongoing and trailing:
            pass  # devam eden seri: sayılmaz
        elif len(run) >= AVAIL_SERIOUS_STREAK and not (complete and types[run[0]] == "end"):
            # Ciddi sakatlık: yok sayılır. Sezon başındaki boşluk (henüz kadroda değil) listeye yazılmaz.
            if not leading:
                obs["serious"].append(len(run))
        else:
            for r in run:
                obs["obs"][types[r]] += 1
        i = j


def merge_obs(items):
    """Birden çok sezonun gözlemlerini toplar."""
    total = _empty_obs()
    for o in items:
        for b in BUCKETS:
            total["played"][b] += o["played"][b]
            total["obs"][b] += o["obs"][b]
        total["team_games"] += o["team_games"]
        total["games"] += o["games"]
        total["serious"] += o["serious"]
    return total


def league_averages(observations):
    """Tür başına lig ortalaması (tüm oyuncuların toplamı). observations: [{pid: obs}, ...]."""
    played = dict.fromkeys(BUCKETS, 0)
    seen = dict.fromkeys(BUCKETS, 0)
    for season in observations:
        for o in season.values():
            for b in BUCKETS:
                played[b] += o["played"][b]
                seen[b] += o["obs"][b]
    avg = {b: played[b] / seen[b] if seen[b] else 0.9 for b in BUCKETS}
    if not seen["end"]:
        avg["end"] = avg["other"]
    return avg


def player_rates(past, current, avg, b2b_share):
    """Oyuncunun tür başına oranı.
    Geçmiş: (oynadığı + AVAIL_PRIOR_GAMES × lig ort.) / (gözlenen + AVAIL_PRIOR_GAMES).
    Bu sezon (b2b, other): geçmiş oranı öncül alır; ağırlığı AVAIL_CURRENT_K maç (türün payına bölünmüş) ile
    ≈ gözlenen / (gözlenen + 20). Sezon sonu oranı sadece geçmişten."""
    rates = {}
    for b in BUCKETS:
        p, o = past["played"][b], past["obs"][b]
        rates[b] = (p + AVAIL_PRIOR_GAMES * avg[b]) / (o + AVAIL_PRIOR_GAMES)
    if current:
        for b, share in (("b2b", b2b_share), ("other", 1 - b2b_share)):
            k = AVAIL_CURRENT_K * share
            p, o = current["played"][b], current["obs"][b]
            rates[b] = (p + k * rates[b]) / (o + k) if o + k else rates[b]
    return {b: min(max(r, 0.0), 1.0) for b, r in rates.items()}


def remaining_types(full_schedule, played_dates, today):
    """Bu sezonun kalan maçlarının türleri (sıralı). full_schedule: takımın tüm takvim tarihleri (sıralı)."""
    types = game_types(full_schedule, complete=True)
    return [t for d, t in zip(full_schedule, types) if d >= today and d not in played_dates]


def games_until_return(full_schedule, played_dates, today, return_date):
    """Dönüş tarihine kadar takımın oynayacağı maç sayısı (bugün dahil, dönüş günü hariç). Tarih yoksa / okunamazsa None."""
    if not isinstance(return_date, str) or not return_date:
        return None
    try:
        ret = pd.Timestamp(return_date[:10]).date()
    except ValueError:
        return None
    return sum(1 for d in full_schedule if today <= d < ret and d not in played_dates)


def expected_games(types, missed, rates):
    """Kalan maçlarda beklenen maç: ilk `missed` maç (kesirli) sakatlıkla kaçar, kalanlara türün oranı uygulanır."""
    total = 0.0
    for i, t in enumerate(types):
        keep = min(max(i + 1 - missed, 0.0), 1.0)
        total += keep * rates[t]
    return total


def fallback_types(remaining):
    """Takvim alınamazsa: son END_GAMES maç 'end', gerisi 'other' (back-to-back payı oranlarla karıştırılır)."""
    n = int(remaining)
    return ["other"] * max(n - AVAIL_END_GAMES, 0) + ["end"] * min(AVAIL_END_GAMES, n)


# ---------- Veri ----------

def _history(season):
    """Geçmiş iki sezonun gözlemleri + bu sezonun takvimi (uzun önbellek)."""
    cached = _history_cache.get(season)
    if cached is not None:
        return cached
    seasons = [previous_season(season), previous_season(previous_season(season))]
    past = []
    for s in seasons:
        try:
            sched = team_schedules(nba_stats.team_game_logs(s))
            past.append(season_observations(nba_stats.player_game_logs(s), sched, complete=True))
        except Exception as e:
            print(f"{s} maç kayıtları alınamadı: {e}")
    try:
        full = team_schedules(nba_stats.season_schedule(season))
    except Exception as e:
        print(f"{season} takvimi alınamadı, kalan maç türleri yaklaşık: {e}")
        full = {}
    data = {"past": past, "schedule": full}
    if past:  # hiçbiri alınamadıysa önbelleğe yazma, sonra tekrar denensin
        _history_cache.set(data, season)
    return data


def _current(season):
    cached = _current_cache.get(season)
    if cached is not None:
        return cached
    played = team_schedules(nba_stats.team_game_logs(season))
    try:  # takas oylamasının maç kayıtlarıyla aynı çağrı (önbellekte tek kopya)
        logs = game_logs.season_box_scores(season)
    except Exception as e:
        print(f"{season} kutu skorları alınamadı, kısa maç kaydı deneniyor: {e}")
        logs = nba_stats.player_game_logs(season)
    obs = season_observations(logs, played, complete=False, ongoing=True)
    data = {"obs": obs, "played": played}
    _current_cache.set(data, season)
    return data


def apply_history_availability(df, season, today=None):
    """AVAILABILITY ve GP_ROS'u geçmiş maç kayıtlarından hesaplar + döküm sütunları (AV_*).
    df'de PLAYER_ID, TEAM_ID, GP_REMAINING, GP_MISSED_INJ olmalı. Veri alınamazsa None döner (çağıran eski yönteme düşer)."""
    today = today or date.today()
    with _lock:
        hist = _history(season)
        if not hist["past"]:
            return None
        try:
            cur = _current(season)
        except Exception as e:
            print(f"{season} maç kayıtları alınamadı: {e}")
            cur = {"obs": {}, "played": {}}
    avg = league_averages(hist["past"] + [cur["obs"]])
    all_obs = merge_obs([o for s in hist["past"] + [cur["obs"]] for o in s.values()])
    seen = all_obs["obs"]["b2b"] + all_obs["obs"]["other"]
    b2b_share = all_obs["obs"]["b2b"] / seen if seen else 0.18

    cols = {k: [] for k in ("AVAILABILITY", "GP_ROS", "AV_B2B", "AV_OTHER", "AV_END",
                            "AV_HIST_GP", "AV_HIST_TEAM_GP", "AV_SERIOUS_N", "AV_SERIOUS_GP", "INJ_GAMES_LEFT")}
    empty = _empty_obs()
    statuses = df["INJ_STATUS"] if "INJ_STATUS" in df else pd.Series("", index=df.index)
    returns = df["INJ_RETURN"] if "INJ_RETURN" in df else pd.Series(None, index=df.index, dtype=object)
    for pid, team, rem, missed, status, ret in zip(df["PLAYER_ID"], df["TEAM_ID"], df["GP_REMAINING"],
                                                   df["GP_MISSED_INJ"].fillna(0), statuses, returns):
        pid, team = int(pid), int(team) if pd.notna(team) else None
        past = merge_obs([s.get(pid, empty) for s in hist["past"]])
        rates = player_rates(past, cur["obs"].get(pid), avg, b2b_share)
        full = hist["schedule"].get(team)
        if full:
            types = remaining_types(full, set(cur["played"].get(team, [])), today)
        else:
            types = fallback_types(rem)
            rates = {**rates, "other": b2b_share * rates["b2b"] + (1 - b2b_share) * rates["other"]}
        if missed >= len(types):
            exp = 0.0
        else:
            exp = expected_games(types, float(missed), rates)
        healthy = max(len(types) - float(missed), 0)
        cols["GP_ROS"].append(round(exp, 1))
        cols["AVAILABILITY"].append(round(exp / healthy, 3) if healthy else 0.0)
        cols["AV_B2B"].append(round(rates["b2b"], 3))
        cols["AV_OTHER"].append(round(rates["other"], 3))
        cols["AV_END"].append(round(rates["end"], 3))
        cols["AV_HIST_GP"].append(past["games"])
        cols["AV_HIST_TEAM_GP"].append(past["team_games"])
        cols["AV_SERIOUS_N"].append(len(past["serious"]))
        cols["AV_SERIOUS_GP"].append(sum(past["serious"]))
        # Sakatın dönüşüne kalan maç: takvimden kesin sayı (GP_MISSED_INJ gün × maç hızı tahminidir)
        left = None
        if status and status != "Out For Season" and full:
            left = games_until_return(full, set(cur["played"].get(team, [])), today, ret)
        cols["INJ_GAMES_LEFT"].append(left)
    for k, v in cols.items():
        df[k] = v
    return df
