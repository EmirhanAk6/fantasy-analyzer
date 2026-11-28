"""Takas oylaması: kişisel linkler, tek oy, gizlilik, bitiş ve yönetici uçları (yayın modunda)."""
import copy
from datetime import timedelta

import pytest

from tests.conftest import NAMES, ROSTERS

ADMIN = {"X-Admin-Key": "gizli-yonetici-anahtari"}


@pytest.fixture
def site(client, go_public, target, monkeypatch):
    """4 takımlı lig (123) yayında ve oylamaya açık; yayın modundaki istemci döner."""
    from app import config
    from app.api import v1
    from app.services import votes
    from app.sources import yahoo_web

    rosters = copy.deepcopy(ROSTERS)
    rosters["Team 3"] = {"team_id": 4, "rank": 4, "record": "0-4-0", "players": NAMES[18:24]}
    monkeypatch.setattr(yahoo_web, "league_rosters", lambda lid: copy.deepcopy(rosters))
    from app.services.publish import publish
    assert publish()["errors"] == {}
    for mod in (v1, votes, config):
        monkeypatch.setattr(mod, "vote_league_ids", lambda: ("123",))
    monkeypatch.setattr(v1, "admin_key", lambda: ADMIN["X-Admin-Key"])
    v1._admin_fails.clear()
    return go_public()


def _link(c, team_key, name=None, rotate=False):
    r = c.post("/api/v1/admin/managers", headers=ADMIN,
               json={"league_id": "123", "team_key": team_key, "display_name": name, "rotate": rotate})
    assert r.status_code == 200, r.text
    return r.json()["token"]


def _open(c, a="1", b="2"):
    r = c.post("/api/v1/admin/polls", headers=ADMIN, json={
        "league_id": "123", "team_a": a, "team_b": b,
        "players_a": [{"id": 1000, "name": NAMES[0]}], "players_b": [{"id": 1006, "name": NAMES[6]}, {"name": NAMES[7]}],
        "snapshot": {"note": "açılış"}})
    assert r.status_code == 201, r.text
    return r.json()


def _tok(t):
    return {"X-Vote-Token": t}


def test_admin_key_required(site, monkeypatch):
    from app.api import v1

    assert site.get("/api/v1/admin/managers?league_id=123").status_code == 403
    assert site.get("/api/v1/admin/managers?league_id=123", headers={"X-Admin-Key": "yanlis"}).status_code == 403
    teams = site.get("/api/v1/admin/managers?league_id=123", headers=ADMIN).json()["items"]
    assert [t["team_key"] for t in teams] == ["1", "2", "3", "4"] and not any(t["has_link"] for t in teams)
    monkeypatch.setattr(v1, "admin_key", lambda: "")
    assert site.get("/api/v1/admin/managers?league_id=123", headers=ADMIN).status_code == 404


def test_admin_lockout(site):
    for _ in range(10):
        site.get("/api/v1/admin/polls?league_id=123", headers={"X-Admin-Key": "yanlis"})
    assert site.get("/api/v1/admin/polls?league_id=123", headers=ADMIN).status_code == 429


def test_personal_link_and_name(site):
    tok = _link(site, "3", "Ahmet")
    me = site.get("/api/v1/vote/me", headers=_tok(tok)).json()
    assert (me["display_name"], me["team_name"], me["team_key"]) == ("Ahmet", "Team 2", "3")
    assert site.get("/api/v1/vote/me").status_code == 401
    assert site.get("/api/v1/vote/me", headers=_tok("uydurma")).status_code == 401
    # Ad değişikliği linki değiştirmez; yenileme eskisini geçersiz kılar
    assert _link(site, "3", "Ahmet K.") is None
    assert site.get("/api/v1/vote/me", headers=_tok(tok)).json()["display_name"] == "Ahmet K."
    new = _link(site, "3", rotate=True)
    assert new and new != tok
    assert site.get("/api/v1/vote/me", headers=_tok(tok)).status_code == 401
    assert site.get("/api/v1/vote/me", headers=_tok(new)).status_code == 200


def test_secret_until_everyone_votes(site):
    t1, t3, t4 = _link(site, "1"), _link(site, "3", "Ahmet"), _link(site, "4")
    poll = _open(site)
    assert poll["voter_count"] == 2 and poll["status"] == "open" and poll["required_approvals"] == 4
    pid = poll["id"]

    # Takasın tarafı oy veremez
    assert site.post(f"/api/v1/polls/{pid}/vote", headers=_tok(t1), json={"vote": "approve"}).status_code == 403
    r = site.post(f"/api/v1/polls/{pid}/vote", headers=_tok(t3), json={"vote": "veto", "reason": "dengesiz"})
    assert r.status_code == 201
    mine = r.json()
    assert mine["my_vote"] == {"vote": "veto", "reason": "dengesiz"} and mine["can_vote"] is False
    assert (mine["approvals"], mine["vetoes"], mine["votes"]) == (None, None, None)
    # Tek oy: ikinci deneme reddedilir, oy değişmez
    assert site.post(f"/api/v1/polls/{pid}/vote", headers=_tok(t3), json={"vote": "approve"}).status_code == 409

    # Diğer seçmen ve yönetici sadece kullanılan oy sayısını görür
    other = site.get(f"/api/v1/polls/{pid}", headers=_tok(t4)).json()
    assert other["votes_cast"] == 1 and other["my_vote"] is None and other["can_vote"] is True
    assert other["votes"] is None and other["approvals"] is None and other["snapshot"] == {"note": "açılış"}
    admin = site.get(f"/api/v1/polls/{pid}", headers=ADMIN).json()
    assert admin["votes"] is None and admin["approvals"] is None

    # Son seçmen oy verince biter; 4 onay yok → reddedildi, oylar açılır
    done = site.post(f"/api/v1/polls/{pid}/vote", headers=_tok(t4), json={"vote": "approve"}).json()
    assert done["status"] == "rejected" and (done["approvals"], done["vetoes"]) == (1, 1)
    assert {v["team_name"]: (v["vote"], v["reason"]) for v in done["votes"]} == {
        "Team 2": ("veto", "dengesiz"), "Team 3": ("approve", None)}
    assert [v["display_name"] for v in done["votes"]] == ["Ahmet", None]
    assert site.post(f"/api/v1/polls/{pid}/vote", headers=_tok(t4), json={"vote": "veto"}).status_code == 409


def test_passes_with_required_approvals(site, monkeypatch):
    from app.services import votes

    monkeypatch.setattr(votes, "VOTE_REQUIRED_APPROVALS", 2)
    t3, t4 = _link(site, "3"), _link(site, "4")
    pid = _open(site)["id"]
    site.post(f"/api/v1/polls/{pid}/vote", headers=_tok(t3), json={"vote": "approve"})
    assert site.post(f"/api/v1/polls/{pid}/vote", headers=_tok(t4), json={"vote": "approve"}).json()["status"] == "passed"


def test_closes_after_deadline(site, monkeypatch):
    from app.services import votes

    t3 = _link(site, "3")
    pid = _open(site)["id"]
    site.post(f"/api/v1/polls/{pid}/vote", headers=_tok(t3), json={"vote": "approve"})
    real = votes._now
    monkeypatch.setattr(votes, "_now", lambda: real() + timedelta(hours=24, seconds=1))
    p = site.get("/api/v1/vote/me", headers=_tok(t3)).json()["polls"][0]
    assert p["status"] == "rejected" and p["approvals"] == 1 and p["votes_cast"] == 1
    detail = site.get(f"/api/v1/polls/{pid}", headers=_tok(t3)).json()
    assert [v["vote"] for v in detail["votes"]] == ["approve", None]  # Team 3 oy vermedi
    assert site.post(f"/api/v1/polls/{pid}/vote", headers=_tok(_link(site, "4")), json={"vote": "veto"}).status_code == 409


def test_cancel_and_validation(site):
    t3 = _link(site, "3")
    bad = {"league_id": "123", "team_a": "1", "team_b": "1", "players_a": [{"name": "x"}], "players_b": [{"name": "y"}]}
    assert site.post("/api/v1/admin/polls", headers=ADMIN, json=bad).status_code == 400
    assert site.post("/api/v1/admin/polls", headers=ADMIN, json=bad | {"team_b": "9"}).status_code == 400
    assert site.post("/api/v1/admin/polls", headers=ADMIN, json=bad | {"team_b": "2", "players_b": []}).status_code == 422
    pid = _open(site)["id"]
    assert site.post(f"/api/v1/admin/polls/{pid}/cancel?league_id=123", headers=ADMIN).json()["status"] == "cancelled"
    assert site.post(f"/api/v1/polls/{pid}/vote", headers=_tok(t3), json={"vote": "approve"}).status_code == 409
    assert site.post(f"/api/v1/polls/{pid}/vote", headers=_tok(t3), json={"vote": "belki"}).status_code == 422
    assert site.get("/api/v1/polls/999", headers=_tok(t3)).status_code == 404


def test_only_vote_leagues(site, monkeypatch):
    from app.api import v1
    from app.services import votes

    tok = _link(site, "3")
    for mod in (v1, votes):
        monkeypatch.setattr(mod, "vote_league_ids", lambda: ())
    assert site.get("/api/v1/vote/me", headers=_tok(tok)).status_code == 401
    assert site.get("/api/v1/admin/managers?league_id=123", headers=ADMIN).status_code == 404
    assert site.get("/api/v1/config").json()["vote_league_ids"] == []
    # Diğer yazma uçları yayın modunda hâlâ kapalı
    assert site.post("/api/v1/players", json={}).status_code == 405
