"""Lig verileri: puan durumu, kadrolar, haftalık eşleşme skorları."""
from app.sources.yahoo_client import YahooClient, txt


class YahooLeague:
    def __init__(self, client=None):
        self.client = client or YahooClient()
        league_id = str(self.client.cfg.get("league_id", "")).strip()
        if not league_id:
            raise RuntimeError("yahoo_config.json içinde league_id boş.")
        game_key = txt(self.client.get("game/nba"), ".//game_key")
        self.league_key = f"{game_key}.l.{league_id}"
        self._cats = None

    def stat_categories(self):
        """Ligin kategori ayarları (sıralı). display_only = sadece gösterim (ör. FGM/FGA)."""
        if self._cats is None:
            root = self.client.get(f"league/{self.league_key}/settings")
            self._cats = [
                {
                    "id": txt(s, "stat_id"),
                    "name": txt(s, "display_name") or txt(s, "name"),
                    "display_only": txt(s, "is_only_display_stat", "0") == "1",
                }
                for s in root.findall(".//settings/stat_categories/stats/stat")
            ]
        return self._cats

    def standings(self):
        root = self.client.get(f"league/{self.league_key}/standings")
        out = {}
        for t in root.findall(".//standings/teams/team"):
            ot = t.find("team_standings/outcome_totals")
            w, l, ti = (txt(ot, k, "0") for k in ("wins", "losses", "ties"))
            rank = txt(t, "team_standings/rank")
            out[txt(t, "team_key")] = {
                "name": txt(t, "name"),
                "manager": txt(t, "managers/manager/nickname"),
                "rank": int(rank) if rank and rank.isdigit() else None,
                "record": f"{w}-{l}-{ti}",
            }
        return out

    def rosters(self):
        root = self.client.get(f"league/{self.league_key}/teams/roster")
        out = {}
        for t in root.findall(".//teams/team"):
            rows = t.findall("roster/players/player")
            players = [txt(p, "name/full") for p in rows]
            out[txt(t, "name")] = {
                "team_key": txt(t, "team_key"),
                "players": [p for p in players if p],
                "il": [n for n, p in zip(players, rows) if n and (txt(p, "selected_position/position") or "").upper().rstrip("+") in ("IL", "IR")],
            }
        return out

    def scoreboard(self, week=None):
        path = f"league/{self.league_key}/scoreboard" + (f";week={week}" if week else "")
        root = self.client.get(path)
        cats = self.stat_categories()
        names = {c["id"]: c["name"] for c in cats}

        matchups = []
        for m in root.findall(".//scoreboard/matchups/matchup"):
            teams = []
            for t in m.findall("teams/team"):
                stats = {
                    names.get(txt(s, "stat_id"), txt(s, "stat_id")): txt(s, "value", "-")
                    for s in t.findall("team_stats/stats/stat")
                }
                teams.append({
                    "team_key": txt(t, "team_key"),
                    "name": txt(t, "name"),
                    "stats": stats,
                    "wins": 0,
                    "ties": 0,
                })

            winners = {}
            for sw in m.findall("stat_winners/stat_winner"):
                sid = txt(sw, "stat_id")
                winners[sid] = "TIE" if txt(sw, "is_tied", "0") == "1" else txt(sw, "winner_team_key")

            for team in teams:
                team["wins"] = sum(1 for w in winners.values() if w == team["team_key"])
                team["ties"] = sum(1 for w in winners.values() if w == "TIE")

            matchups.append({
                "week": txt(m, "week"),
                "status": txt(m, "status"),
                "categories": [
                    {"name": c["name"], "display_only": c["display_only"], "winner": winners.get(c["id"])}
                    for c in cats
                ],
                "teams": teams,
            })

        week = txt(root, ".//scoreboard/week") or (matchups[0]["week"] if matchups else None)
        return {"week": week, "matchups": matchups}