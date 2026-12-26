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


def _tok(t, device=None):
    """Kişisel link başlıkları; cihaz verilmezse her link kendi cihazından açılır."""
    return {"X-Vote-Token": t, "X-Device-Id": device or f"cihaz-{t[:24]}-0123456789"}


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
    assert poll["voter_count"] == 2 and poll["status"] == "open" and poll["required_approvals"] == 2
    pid = poll["id"]

    # Takasın tarafı oy veremez
    assert site.post(f"/api/v1/polls/{pid}/vote", headers=_tok(t1), json={"vote": "approve"}).status_code == 403
    r = site.post(f"/api/v1/polls/{pid}/vote", headers=_tok(t3), json={"vote": "veto", "veto_reason": "side_a", "reason": "dengesiz"})
    assert r.status_code == 201
    mine = r.json()
    assert mine["my_vote"] == {"vote": "veto", "veto_reason": "side_a", "reason": "dengesiz"} and mine["can_vote"] is False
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
    assert {v["team_name"]: (v["vote"], v["veto_reason"], v["reason"]) for v in done["votes"]} == {
        "Team 2": ("veto", "side_a", "dengesiz"), "Team 3": ("approve", None, None)}
    assert [v["display_name"] for v in done["votes"]] == ["Ahmet", None]
    assert site.post(f"/api/v1/polls/{pid}/vote", headers=_tok(t4), json={"vote": "veto", "veto_reason": "balance"}).status_code == 409


def test_passes_with_required_approvals(site):
    # Varsayılan kural: 5 ve altı oy → 2 onay yeter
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
    assert site.post(f"/api/v1/polls/{pid}/vote", headers=_tok(_link(site, "4")), json={"vote": "veto", "veto_reason": "balance"}).status_code == 409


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


def test_link_bound_to_first_device(site):
    tok = _link(site, "3", "Ahmet")
    phone, laptop = "telefon-0123456789abcdef", "bilgisayar-0123456789ab"
    assert site.get("/api/v1/vote/me", headers={"X-Vote-Token": tok}).status_code == 400  # cihaz kimliği yok
    assert site.get("/api/v1/vote/me", headers=_tok(tok, phone)).status_code == 200
    r = site.get("/api/v1/vote/me", headers=_tok(tok, laptop))
    assert r.status_code == 403 and "başka bir cihaza bağlı" in r.json()["detail"]
    teams = {t["team_key"]: t for t in site.get("/api/v1/admin/managers?league_id=123", headers=ADMIN).json()["items"]}
    assert teams["3"]["has_device"] and teams["3"]["device_bound_at"] and not teams["4"]["has_device"]

    # Yönetici cihazı sıfırlar: link yeni cihaza bağlanır, eski cihaz artık giremez
    r = site.post("/api/v1/admin/managers", headers=ADMIN, json={"league_id": "123", "team_key": "3", "reset_device": True})
    assert r.status_code == 200 and r.json()["token"] is None
    assert site.get("/api/v1/vote/me", headers=_tok(tok, laptop)).status_code == 200
    assert site.get("/api/v1/vote/me", headers=_tok(tok, phone)).status_code == 403
    # Yeni link de cihaz bağını kaldırır
    new = _link(site, "3", rotate=True)
    assert site.get("/api/v1/vote/me", headers=_tok(new, phone)).status_code == 200


def test_one_device_one_team(site):
    t3, t4 = _link(site, "3"), _link(site, "4")
    device = "ortak-cihaz-0123456789"
    assert site.get("/api/v1/vote/me", headers=_tok(t3, device)).status_code == 200
    pid = _open(site)["id"]
    # Aynı tarayıcıdan ikinci takımın linki: ne giriş ne oy
    r = site.get("/api/v1/vote/me", headers=_tok(t4, device))
    assert r.status_code == 403 and "Team 2" in r.json()["detail"]
    assert site.post(f"/api/v1/polls/{pid}/vote", headers=_tok(t4, device), json={"vote": "approve"}).status_code == 403
    # İkinci link başka cihazda çalışır
    assert site.post(f"/api/v1/polls/{pid}/vote", headers=_tok(t4), json={"vote": "approve"}).status_code == 201


def test_same_network_flagged_after_close(site):
    t3, t4 = _link(site, "3"), _link(site, "4")
    pid = _open(site)["id"]
    site.post(f"/api/v1/polls/{pid}/vote", headers=_tok(t3), json={"vote": "approve"})
    open_view = site.get(f"/api/v1/polls/{pid}", headers=_tok(t4)).json()
    assert open_view["votes"] is None  # açıkken hiçbir şey sızmaz
    done = site.post(f"/api/v1/polls/{pid}/vote", headers=_tok(t4), json={"vote": "veto", "veto_reason": "balance"}).json()
    # Test istemcisinde iki oy da aynı adresten gelir
    assert [v["same_network"] for v in done["votes"]] == [True, True]


def test_ip_hash_is_keyed():
    from app.services.votes import hash_ip

    assert hash_ip("1.2.3.4") == hash_ip("1.2.3.4") != hash_ip("1.2.3.5")
    import hashlib
    assert hash_ip("1.2.3.4") != hashlib.sha256(b"1.2.3.4").hexdigest()
    assert hash_ip(None) is None


def test_tiered_rule_default():
    from app.services import votes

    rule = votes.normalize_rule(votes.VOTE_DEFAULT_RULE)
    assert [votes.required_for(rule, n) for n in range(11)] == [2, 2, 2, 2, 2, 2, 3, 3, 3, 4, 4]


@pytest.mark.parametrize("rule", [
    [], [{"min_votes": 5, "approvals": 2}],                                  # 0 kademesi yok
    [{"min_votes": 0, "approvals": 2}, {"min_votes": 0, "approvals": 3}],    # aynı oy sayısı
    [{"min_votes": 0, "approvals": 0}],                                      # onay en az 1
    [{"min_votes": 0, "approvals": 1}, {"min_votes": 3, "approvals": 4}],    # 3 oyla 4 onay olmaz
])
def test_rule_validation(rule):
    from app.services import votes

    with pytest.raises(votes.VoteError):
        votes.normalize_rule(rule)


def test_admin_rule_endpoint(site):
    r = site.get("/api/v1/admin/vote-rule?league_id=123", headers=ADMIN).json()
    assert r["is_default"] and r["rule"][0] == {"min_votes": 9, "approvals": 4}
    assert site.get("/api/v1/admin/vote-rule?league_id=123").status_code == 403
    bad = site.post("/api/v1/admin/vote-rule", headers=ADMIN, json={"league_id": "123", "rule": [{"min_votes": 2, "approvals": 1}]})
    assert bad.status_code == 400
    r = site.post("/api/v1/admin/vote-rule", headers=ADMIN, json={"league_id": "123", "rule": [
        {"min_votes": 0, "approvals": 1}, {"min_votes": 2, "approvals": 2}]}).json()
    assert not r["is_default"] and r["rule"] == [{"min_votes": 2, "approvals": 2}, {"min_votes": 0, "approvals": 1}]
    r = site.post("/api/v1/admin/vote-rule", headers=ADMIN, json={"league_id": "123", "rule": None}).json()
    assert r["is_default"]


def test_rule_fixed_at_open_and_uses_cast_votes(site, monkeypatch):
    """Kural açılışta sabitlenir; süre dolunca kullanılan oy sayısının kademesi uygulanır."""
    from app.services import votes

    site.post("/api/v1/admin/vote-rule", headers=ADMIN, json={"league_id": "123", "rule": [
        {"min_votes": 2, "approvals": 2}, {"min_votes": 0, "approvals": 1}]})
    t3 = _link(site, "3")
    pid = _open(site)["id"]
    # Açıldıktan sonra kural değişse de bu oylama eski kuralla biter
    site.post("/api/v1/admin/vote-rule", headers=ADMIN, json={"league_id": "123", "rule": None})
    site.post(f"/api/v1/polls/{pid}/vote", headers=_tok(t3), json={"vote": "approve"})
    real = votes._now
    monkeypatch.setattr(votes, "_now", lambda: real() + timedelta(hours=24, seconds=1))
    p = site.get(f"/api/v1/polls/{pid}", headers=_tok(t3)).json()
    assert p["status"] == "passed" and p["required_approvals"] == 1 and p["votes_cast"] == 1
    assert p["approval_rule"][0] == {"min_votes": 2, "approvals": 2}


def test_admin_sets_duration(site):
    from datetime import datetime

    def opened(hours=None):
        body = {"league_id": "123", "team_a": "1", "team_b": "2", "players_a": [{"name": NAMES[0]}],
                "players_b": [{"name": NAMES[6]}]}
        if hours is not None:
            body["duration_hours"] = hours
        return site.post("/api/v1/admin/polls", headers=ADMIN, json=body)

    def hours(p):
        return (datetime.fromisoformat(p["closes_at"]) - datetime.fromisoformat(p["opens_at"])).total_seconds() / 3600

    assert round(hours(opened().json())) == 24  # varsayılan
    assert round(hours(opened(6).json()), 2) == 6
    assert round(hours(opened(1.5).json()), 2) == 1.5
    assert opened(0.5).status_code == 422 and opened(169).status_code == 422


def test_closes_after_custom_duration(site, monkeypatch):
    from app.services import votes

    t3 = _link(site, "3")
    r = site.post("/api/v1/admin/polls", headers=ADMIN, json={
        "league_id": "123", "team_a": "1", "team_b": "2", "players_a": [{"name": NAMES[0]}],
        "players_b": [{"name": NAMES[6]}], "duration_hours": 2})
    pid = r.json()["id"]
    site.post(f"/api/v1/polls/{pid}/vote", headers=_tok(t3), json={"vote": "approve"})
    real = votes._now
    monkeypatch.setattr(votes, "_now", lambda: real() + timedelta(hours=1))
    assert site.get(f"/api/v1/polls/{pid}", headers=_tok(t3)).json()["status"] == "open"
    monkeypatch.setattr(votes, "_now", lambda: real() + timedelta(hours=2, seconds=1))
    assert site.get(f"/api/v1/polls/{pid}", headers=_tok(t3)).json()["status"] != "open"


def test_admin_sees_who_voted_not_what(site):
    t3, t4 = _link(site, "3", "Ahmet"), _link(site, "4")
    pid = _open(site)["id"]
    site.post(f"/api/v1/polls/{pid}/vote", headers=_tok(t3), json={"vote": "veto", "veto_reason": "side_a", "reason": "dengesiz"})

    for p in (site.get("/api/v1/admin/polls?league_id=123", headers=ADMIN).json()["items"][0],
              site.get(f"/api/v1/polls/{pid}", headers=ADMIN).json()):
        assert p["status"] == "open" and p["votes"] is None and p["approvals"] is None and p["vetoes"] is None
        turnout = {t["team_key"]: t for t in p["turnout"]}
        assert set(turnout) == {"3", "4"}
        assert turnout["3"]["voted"] is True and turnout["3"]["display_name"] == "Ahmet" and turnout["3"]["voted_at"]
        assert turnout["4"]["voted"] is False and turnout["4"]["voted_at"] is None
        assert all(set(t) == {"team_key", "team_name", "display_name", "voted", "voted_at"} for t in p["turnout"])

    # Seçmenler kimin oy kullandığını görmez
    assert site.get(f"/api/v1/polls/{pid}", headers=_tok(t4)).json()["turnout"] is None
    assert site.get("/api/v1/vote/me", headers=_tok(t4)).json()["polls"][0]["turnout"] is None


def test_admin_checks_result_now(site):
    """Yönetici istediği an 'şimdi bitse geçer mi' sorar: sadece geçer/geçmez, onay/veto sayıları yok."""
    t3, t4 = _link(site, "3"), _link(site, "4")
    pid = _open(site)["id"]
    url = f"/api/v1/admin/polls/{pid}/check?league_id=123"

    r = site.get(url, headers=ADMIN).json()
    assert (r["passes"], r["votes_cast"], r["voter_count"], r["required_approvals"]) == (False, 0, 2, 2)
    assert r["league_rule_differs"] is False and r["passes_league_rule"] is None
    assert not {"approvals", "vetoes", "votes"} & set(r)

    # 1 onay: oylamanın kuralıyla (0-5 oy → 2 onay) geçmez; ligin kuralı sonradan 1 onaya inerse ona göre geçer
    site.post(f"/api/v1/polls/{pid}/vote", headers=_tok(t3), json={"vote": "approve"})
    assert site.get(url, headers=ADMIN).json()["passes"] is False
    site.post("/api/v1/admin/vote-rule", headers=ADMIN, json={"league_id": "123", "rule": [{"min_votes": 0, "approvals": 1}]})
    r = site.get(url, headers=ADMIN).json()
    assert r["passes"] is False and r["league_rule_differs"] is True and r["passes_league_rule"] is True
    # Kontrol oylamayı bitirmez, seçmenler hâlâ sonucu göremez
    p = site.get(f"/api/v1/polls/{pid}", headers=_tok(t4)).json()
    assert p["status"] == "open" and p["approvals"] is None

    # Sadece yönetici; başka lig 404; bitmiş oylama 409
    assert site.get(url).status_code == 403
    assert site.get(url, headers=_tok(t4)).status_code == 403
    assert site.get(f"/api/v1/admin/polls/{pid}/check?league_id=999", headers=ADMIN).status_code == 404
    site.post(f"/api/v1/polls/{pid}/vote", headers=_tok(t4), json={"vote": "approve"})
    assert site.get(url, headers=ADMIN).status_code == 409


def test_veto_needs_reason(site):
    t3, t4 = _link(site, "3"), _link(site, "4")
    pid = _open(site)["id"]
    vote = lambda tok, **body: site.post(f"/api/v1/polls/{pid}/vote", headers=_tok(tok), json=body)
    assert vote(t3, vote="veto").status_code == 400
    assert vote(t3, vote="veto", veto_reason="uydurma").status_code == 422
    assert vote(t3, vote="veto", veto_reason="other", reason="  ").status_code == 400   # Diğer: açıklama zorunlu
    # Reddedilen denemeler oy sayılmaz
    assert site.get("/api/v1/vote/me", headers=_tok(t3)).json()["polls"][0]["votes_cast"] == 0
    r = vote(t3, vote="veto", veto_reason="injury")
    assert r.status_code == 201 and r.json()["my_vote"] == {"vote": "veto", "veto_reason": "injury", "reason": None}
    # Açıkken başkasının sebebi görünmez; onayda sebep saklanmaz
    other = site.get(f"/api/v1/polls/{pid}", headers=_tok(t4)).json()
    assert other["votes"] is None and other["my_vote"] is None
    done = vote(t4, vote="approve", veto_reason="balance").json()
    assert [(v["vote"], v["veto_reason"]) for v in done["votes"]] == [("veto", "injury"), ("approve", None)]
