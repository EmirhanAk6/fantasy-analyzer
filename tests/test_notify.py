"""Telegram bildirimleri: bağlama, oylama ve sakatlık mesajları (Telegram sahte)."""
from datetime import timedelta

import pytest
from sqlalchemy.orm import Session

from tests.test_votes import ADMIN, _link, _open, _tok, site  # noqa: F401 (site: fixture)


@pytest.fixture
def bot(monkeypatch):
    from app.services import notify
    from app.sources import telegram

    class Bot:
        sent, inbox, blocked = [], [], set()

        def clear(self):
            out, self.sent = self.sent, []
            return out

    b = Bot()
    b.sent, b.inbox, b.blocked = [], [], set()

    def send(chat, text):
        if chat in b.blocked:
            raise telegram.TelegramError(403, "blocked")
        b.sent.append((chat, text))

    monkeypatch.setattr(telegram, "bot_username", lambda: "fantazi_test_bot")
    monkeypatch.setattr(telegram, "updates", lambda offset: [u for u in b.inbox if u["update_id"] >= offset])
    monkeypatch.setattr(telegram, "send", send)
    monkeypatch.setattr(notify, "vote_league_ids", lambda: ("123",))
    return b


def _say(bot, chat, text):
    bot.inbox.append({"update_id": len(bot.inbox) + 1, "message": {"chat": {"id": chat, "type": "private"}, "text": text}})


def _connect(site, target, bot, team, chat):
    from app.services import notify

    tok = _tok(_link(site, team))
    notify.run(target)  # bot adı kaydedilir
    url = site.post("/api/v1/vote/telegram", headers=tok).json()["url"]
    assert url.startswith("https://t.me/fantazi_test_bot?start=")
    _say(bot, chat, "/start " + url.split("start=")[1])
    notify.run(target)
    return tok


def test_link_status_and_stop(site, target, bot):
    from app.services import notify

    assert site.get("/api/v1/vote/telegram").status_code == 401
    tok = _tok(_link(site, "3"))
    assert site.get("/api/v1/vote/telegram", headers=tok).json() == {"available": False, "linked": False}
    assert site.post("/api/v1/vote/telegram", headers=tok).status_code == 503
    notify.run(target)
    code = site.post("/api/v1/vote/telegram", headers=tok).json()["url"].split("start=")[1]
    _say(bot, 77, f"/start {code}")
    notify.run(target)
    assert site.get("/api/v1/vote/telegram", headers=tok).json() == {"available": True, "linked": True}
    # Kod tek kullanımlık: başka sohbet aynı kodla bağlanamaz
    bot.clear()
    _say(bot, 88, f"/start {code}")
    notify.run(target)
    assert bot.sent[0][0] == 88 and "süresi dolmuş" in bot.sent[0][1]
    _say(bot, 77, "/stop")
    notify.run(target)
    assert site.get("/api/v1/vote/telegram", headers=tok).json()["linked"] is False


def test_poll_messages_once_and_only_to_voters(site, target, bot):
    from app.db.models import TradePoll
    from app.services import notify

    voter = _connect(site, target, bot, "3", 33)
    _connect(site, target, bot, "1", 11)  # takasın tarafı
    _connect(site, target, bot, "4", 44)
    bot.clear()
    poll = _open(site)
    notify.run(target)
    notify.run(target)
    assert sorted(c for c, _ in bot.sent) == [33, 44] and all("Yeni takas oylaması" in t for _, t in bot.clear())

    assert site.post(f"/api/v1/polls/{poll['id']}/vote", headers=voter, json={"vote": "approve"}).status_code == 201
    with Session(target) as s:  # bitmesine 2 saat kaldı
        p = s.get(TradePoll, poll["id"])
        p.closes_at = notify._now() + timedelta(hours=2)
        s.commit()
    notify.run(target)
    assert [c for c, _ in bot.sent] == [44] and "2 saat" in bot.clear()[0][1]  # 33 oy verdi

    with Session(target) as s:  # süre doldu; siteye giren olmadan kapanır
        s.get(TradePoll, poll["id"]).closes_at = notify._now() - timedelta(minutes=1)
        s.commit()
    notify.run(target)
    notify.run(target)
    msgs = bot.clear()
    assert sorted(c for c, _ in msgs) == [11, 33, 44] and all("reddedildi" in t for _, t in msgs)
    assert not any("onay," in t or "Team 2" in t for _, t in msgs)  # kimin ne oy verdiği yazmaz


def test_finished_poll_is_not_sent_to_new_member_and_blocked_user_is_removed(site, target, bot):
    from app.services import notify

    poll = _open(site)
    site.post(f"/api/v1/admin/polls/{poll['id']}/cancel?league_id=123", headers=ADMIN)
    tok = _connect(site, target, bot, "3", 33)
    bot.clear()
    notify.run(target)
    assert bot.sent == []
    bot.blocked.add(33)
    _open(site)
    notify.run(target)
    assert site.get("/api/v1/vote/telegram", headers=tok).json()["linked"] is False


def test_one_member_failing_does_not_block_others(site, target, bot, monkeypatch):
    from app.services import notify
    from app.sources import telegram

    _connect(site, target, bot, "3", 33)
    _connect(site, target, bot, "4", 44)
    bot.clear()
    ok = telegram.send

    def flaky(chat, text):
        if chat == 33:
            raise telegram.TelegramError(400, "chat not found")
        ok(chat, text)

    monkeypatch.setattr(telegram, "send", flaky)
    _open(site)
    notify.run(target)
    assert [c for c, _ in bot.clear()] == [44]
    monkeypatch.setattr(telegram, "send", ok)
    notify.run(target)
    assert [c for c, _ in bot.sent] == [33]


def test_injury_change_goes_to_owner(site, target, bot, monkeypatch):
    from app.services import notify

    _connect(site, target, bot, "1", 11)
    _connect(site, target, bot, "2", 22)
    bot.clear()
    table = notify.build_player_table()
    monkeypatch.setattr(notify, "build_player_table", lambda: table.copy())
    assert notify.check_injuries(target) == 0  # ilk çalışma: sadece kaydeder
    table.loc[table["PLAYER_ID"] == 1000, ["INJ_STATUS", "INJ_TYPE", "INJ_RETURN"]] = ["Out", "Ankle", "2027-01-05"]
    assert notify.check_injuries(target) == 1
    [(chat, text)] = bot.clear()
    assert chat == 11 and "Player0 Name: Out (Ankle)" in text and "2027-01-05" in text
    assert notify.check_injuries(target) == 0
    # Rapor boş geldiyse (ESPN hatası) kimse iyileşmiş sayılmaz
    table["INJ_STATUS"] = ""
    assert notify.check_injuries(target) == 0


def test_token_never_leaks_into_errors(monkeypatch):
    import requests

    from app.sources import telegram

    monkeypatch.setattr(telegram, "token", lambda: "gizli-anahtar")

    def fail(url, **kw):
        raise requests.ConnectionError(f"hata: {url}")

    monkeypatch.setattr(telegram.requests, "post", fail)
    with pytest.raises(telegram.TelegramError) as e:
        telegram.send(1, "x")
    assert "gizli" not in str(e.value)
