"""Telegram bildirimleri (oylama açık ligde, kişisel linki olan üyelere).

- Bağlama: üye Oylama sayfasında düğmeye basar, site tek kullanımlık kod üretir (veritabanında sadece özeti, 30 dk geçerli);
  t.me/BOT?start=KOD açılınca bot kodu alır, yayıncı sohbeti o takıma bağlar. /stop bağı kaldırır.
- Gönderen: bilgisayardaki yayıncı (`run`, `check_injuries`). Bilgisayar kapalıyken bildirim gitmez; açılınca oylama
  bildirimleri gecikmeli gider. Bot anahtarı buluta gitmez.
- Oylama: açılınca (oy verecek olanlara), bitmesine NOTIFY_CLOSING_HOURS kala (oy vermemişlere), bitince (herkese).
- Sakatlık: takımındaki oyuncunun durumu değişince. İlk çalışmada sadece mevcut durum kaydedilir.
- notify_state: gönderilen oylama bildirimleri (tekrar gitmesin), son sakatlık durumu, bot adı, getUpdates konumu.
"""
import secrets
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.config import NOTIFY_CLOSING_HOURS, NOTIFY_CODE_MINUTES, site_url, vote_league_ids
from app.db.models import LeagueManager, NotifyState, TelegramLink, TradePoll
from app.services import votes
from app.services.players import attach_owners, build_player_table
from app.services.rosters import load_rosters
from app.sources import telegram

BOT, OFFSET = "tg:bot", "tg:offset"


def _now():
    return datetime.now(timezone.utc)


def _get(s, key):
    row = s.get(NotifyState, key)
    return row.value if row else None


def _set(s, key, value):
    row = s.get(NotifyState, key)
    if row:
        row.value = value
    else:
        s.add(NotifyState(key=key, value=value))


# ---------- Site: bağlama ----------
def status(me):
    """{available, linked}. available: yayıncı botu çalıştırmış."""
    with Session(votes._engine()) as s:
        link = s.get(TelegramLink, (me["league_id"], me["team_key"]))
        return {"available": bool(_get(s, BOT)), "linked": bool(link and link.chat_id)}


def create_link(me):
    """Bota bağlanma adresi (tek kullanımlık kodla)."""
    with Session(votes._engine()) as s:
        bot = _get(s, BOT)
        if not bot:
            raise votes.VoteError(503, "Telegram bildirimleri henüz kurulmadı.")
        code = secrets.token_urlsafe(24)
        link = s.get(TelegramLink, (me["league_id"], me["team_key"]))
        if link is None:
            link = TelegramLink(league_id=me["league_id"], team_key=me["team_key"])
            s.add(link)
        link.code_hash = votes.hash_token(code)
        link.code_expires_at = _now() + timedelta(minutes=NOTIFY_CODE_MINUTES)
        s.commit()
        return {"url": f"https://t.me/{bot}?start={code}"}


def unlink(me):
    with Session(votes._engine()) as s:
        s.execute(delete(TelegramLink).where(TelegramLink.league_id == me["league_id"], TelegramLink.team_key == me["team_key"]))
        s.commit()
    return status(me)


# ---------- Yayıncı: gönderme ----------
def enabled():
    return bool(telegram.token() and vote_league_ids())


def _send(s, link, text):
    """Mesajı gönderir. Kullanıcı botu engellediyse bağ silinir. Diğer hatalar çağırana çıkar."""
    try:
        telegram.send(link.chat_id, text)
        return True
    except telegram.TelegramError as e:
        if e.code != 403:
            raise
        s.delete(link)
        s.commit()
        return False


def _reply(chat_id, text):
    try:
        telegram.send(chat_id, text)
    except telegram.TelegramError as e:
        print(f"⚠️  Telegram yanıtı gönderilemedi: {e}")


def _process_updates(s):
    if not _get(s, BOT):
        _set(s, BOT, telegram.bot_username())
        s.commit()
    for u in telegram.updates(_get(s, OFFSET) or 0):
        msg = u.get("message") or {}
        chat, text = msg.get("chat") or {}, str(msg.get("text") or "").strip()
        reply = None
        if chat.get("type") == "private":
            if text.startswith("/start "):
                reply = _bind(s, chat["id"], text.split(maxsplit=1)[1])
            elif text.startswith("/stop"):
                s.execute(delete(TelegramLink).where(TelegramLink.chat_id == chat["id"]))
                reply = "Bildirimler kapatıldı. Yeniden açmak için sitedeki Oylama sayfasını kullan."
            else:
                reply = "Bildirimleri açmak için sitedeki Oylama sayfasında \"Telegram'ı bağla\"ya bas. Kapatmak için /stop yaz."
        _set(s, OFFSET, u["update_id"] + 1)
        s.commit()  # yanıt gitmese de aynı mesaj yeniden işlenmesin
        if reply:
            _reply(chat["id"], reply)


def _bind(s, chat_id, code):
    link = s.scalar(select(TelegramLink).where(TelegramLink.code_hash == votes.hash_token(code)))
    if link is None or votes._aware(link.code_expires_at) < _now():
        return "Bağlantının süresi dolmuş. Sitedeki Oylama sayfasından yeniden dene."
    link.chat_id, link.linked_at, link.code_hash, link.code_expires_at = chat_id, _now(), None, None
    m = s.scalar(select(LeagueManager).where(LeagueManager.league_id == link.league_id, LeagueManager.team_key == link.team_key))
    return (f"Bağlandı: {m.team_name if m else 'takımın'}. Oylama açılınca, süresi dolarken ve oyuncun sakatlanınca haber vereceğim. "
            "Kapatmak için /stop yaz.")


def _trade_text(p):
    names = lambda side: ", ".join(x["name"] for x in side)
    return f"{p.team_a_name}: {names(p.players_a)}\n{p.team_b_name}: {names(p.players_b)}"


def _vote_hint(p):
    # Telegram'ın kendi tarayıcısı ayrı cihaz sayılır; kişisel link orada çalışmaz
    return f"Oy vermek için siteyi, kişisel linkini açtığın tarayıcıda aç:\n{site_url()}/?lig={p.league_id}#oylama"


def _poll_message(p, link, voted, now):
    """Bu üyeye şu an gitmesi gereken bildirim: (tür, metin) ya da None."""
    can_vote = link.team_key in {v["team_key"] for v in p.voters}
    if p.status == votes.OPEN:
        if not can_vote or voted:
            return None
        left = votes._aware(p.closes_at) - now
        if left <= timedelta(hours=NOTIFY_CLOSING_HOURS):
            hours = max(1, round(left.total_seconds() / 3600))
            return "closing", f"⏳ Oylamanın bitmesine yaklaşık {hours} saat var, oyunu henüz kullanmadın.\n\n{_trade_text(p)}\n\n{_vote_hint(p)}"
        return "open", f"🗳️ Yeni takas oylaması açıldı.\n\n{_trade_text(p)}\n\n{_vote_hint(p)}"
    # Bağlanmadan önce biten oylamalar bildirilmez
    if p.closed_at is None or votes._aware(p.closed_at) < votes._aware(link.linked_at):
        return None
    if p.status == votes.CANCELLED:
        return "closed", f"Takas oylaması iptal edildi.\n\n{_trade_text(p)}"
    return "closed", f"{'✅ Takas onaylandı' if p.status == votes.PASSED else '❌ Takas reddedildi'}.\n\n{_trade_text(p)}\n\nAyrıntı: {site_url()}/?lig={p.league_id}#oylama"


def _notify_polls(s):
    now, sent = _now(), 0
    recent = now - timedelta(days=2)
    for league_id in vote_league_ids():
        links = list(s.scalars(select(TelegramLink).where(TelegramLink.league_id == league_id, TelegramLink.chat_id.is_not(None))))
        polls = s.scalars(select(TradePoll).where(TradePoll.league_id == league_id)
                          .where((TradePoll.status == votes.OPEN) | (TradePoll.closed_at >= recent))).all()
        for p in polls:
            cast = votes._votes(s, p.id)
            if votes._settle(s, p, cast, now):  # süresi dolduysa siteye kimse girmeden de kapanır
                s.commit()
            voted = {v.team_key for v in cast}
            for link in list(links):
                item = _poll_message(p, link, link.team_key in voted, now)
                key = item and f"poll:{p.id}:{item[0]}:{link.team_key}"
                if not item or _get(s, key):
                    continue
                try:
                    ok = _send(s, link, item[1])
                except telegram.TelegramError as e:  # bir üyedeki hata diğerlerini durdurmasın; sonraki turda yeniden denenir
                    print(f"⚠️  Oylama bildirimi gönderilemedi ({link.team_key}): {e}")
                    continue
                if ok:
                    sent += 1
                    _set(s, key, True)
                    if item[0] == "closing":  # kısa oylamada ardından "yeni oylama" gitmesin
                        _set(s, f"poll:{p.id}:open:{link.team_key}", True)
                    s.commit()
                else:
                    links.remove(link)
    return sent


def run(engine):
    """Yayıncı döngüsünden sık çağrılır: gelen mesajlar + oylama bildirimleri. Gönderilen bildirim sayısı."""
    with Session(engine) as s:
        _process_updates(s)
        return _notify_polls(s)


def _injury_text(name, old, new, ret, kind):
    detail = f" ({kind})" if kind else ""
    if not new:
        return f"✅ {name} sakatlık listesinden çıktı."
    back = f" Tahmini dönüş: {ret}." if ret else ""
    return f"🚑 {name}: {new}{detail}.{' Önceki durum: ' + old + '.' if old else ''}{back}"


def check_injuries(engine):
    """Bağlı üyelerin oyuncularında değişen sakatlık durumları. Gönderilen mesaj sayısı."""
    sent = 0
    with Session(engine) as s:
        for league_id in vote_league_ids():
            links = list(s.scalars(select(TelegramLink).where(TelegramLink.league_id == league_id, TelegramLink.chat_id.is_not(None))))
            if not links:
                continue
            rosters, _ = load_rosters(league_id)
            keys = {name: votes.team_key(info, name) for name, info in rosters.items()}
            df, _ = attach_owners(build_player_table(), rosters)
            if not (df["INJ_STATUS"].fillna("") != "").any():
                continue  # rapor alınamamış: herkes iyileşmiş gibi görünmesin
            owned = df[df["FANTASY_TEAM"].isin(keys)]
            state_key = f"injuries:{league_id}"
            before = _get(s, state_key)
            after = {str(int(r.PLAYER_ID)): r.INJ_STATUS or "" for r in owned.itertuples()}
            lines = {}
            for r in owned.itertuples() if before is not None else ():
                pid = str(int(r.PLAYER_ID))
                # Kadroya yeni giren oyuncunun önceki durumu bilinmez: bildirilmez
                if pid in before and before[pid] != after[pid]:
                    text = lambda v: v if isinstance(v, str) else ""
                    lines.setdefault(keys[r.FANTASY_TEAM], []).append(
                        _injury_text(r.PLAYER_NAME, before[pid], after[pid], text(r.INJ_RETURN), text(r.INJ_TYPE)))
            _set(s, state_key, after)
            s.commit()
            for link in links:
                if link.team_key not in lines:
                    continue
                try:
                    sent += _send(s, link, "\n".join(lines[link.team_key]))
                except telegram.TelegramError as e:
                    print(f"⚠️  Sakatlık bildirimi gönderilemedi: {e}")
    return sent
