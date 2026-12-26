"""Takas oylaması (sadece VOTE_LEAGUE_ID'deki liglerde).

- Kimlik: her takım yöneticisine kalıcı kişisel link verilir (anahtar). Veritabanında sadece SHA-256 özeti tutulur;
  link sızarsa yönetici yeniler, eski anahtar geçersiz olur.
- Cihaz kilidi: tarayıcı rastgele bir cihaz kimliği gönderir (X-Device-Id). Link ilk açıldığı cihaza bağlanır, başka cihazda
  çalışmaz; bir cihaz ligde tek takıma bağlı olabilir (aynı tarayıcıdan iki link kullanılamaz). Yönetici cihazı sıfırlayabilir.
- Aynı ağ: her oyun geldiği adresin HMAC özeti saklanır (adresin kendisi değil). Aynı ağdan birden fazla takım oy verdiyse
  sonuçta işaretlenir; engellenmez (mobil operatörlerde ve aynı evde farklı kişiler aynı adresi paylaşabilir).
- Oylamayı sadece yönetici (ADMIN_KEY) açar. Seçmenler açılışta sabitlenir: ligdeki takımlar, takasın iki tarafı hariç.
- Veto için sebep seçmek zorunlu (VETO_REASONS); "other" seçilirse açıklama da zorunlu. Sebepler sonuçla birlikte açılır.
- Her takım bir kez oy verir (değiştirilemez). Oylama açıkken kimseye (yöneticiye de) kimin ne oy verdiği ve
  onay/veto sayıları gösterilmez; sadece kaç oy kullanıldığı ve kişinin kendi oyu. Yönetici istediği an "şimdi bitse geçer mi"
  sonucunu sorabilir (check_poll): sadece geçer/geçmez, sayılar yok.
- Bitiş: bütün seçmenler oy verince ya da süre (yönetici açarken belirler, varsayılan VOTE_DURATION_SECONDS) dolunca. Süre kontrolü istek geldiğinde yapılır.
  Sonuç kademeli: kullanılan oy sayısına göre gereken onay (varsayılan 9+ oy → 4, 6-8 → 3, 0-5 → 2; VOTE_DEFAULT_RULE).
  Kural lig başına yönetim sayfasından değişir (vote_settings), açılışta oylamaya sabitlenir: açık oylama etkilenmez.
"""
import hashlib
import hmac
import re
import secrets
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import (
    VOTE_DURATION_SECONDS,
    VOTE_MAX_OPEN_POLLS,
    VOTE_REASON_MAX,
    VOTE_DEFAULT_RULE,
    VOTE_RULE_MAX_TIERS,
    VOTE_RULE_MAX_VALUE,
    VOTE_TOKEN_BYTES,
    admin_key,
    vote_league_ids,
)
from app.db import session as db
from app.db.models import LeagueManager, PollVote, TradePoll, VoteSetting
from app.services.rosters import load_rosters

OPEN, PASSED, REJECTED, CANCELLED = "open", "passed", "rejected", "cancelled"
VOTES = ("approve", "veto")
# side_a / side_b: o taraf fazla kazanıyor; balance: lig dengesi bozuluyor; tanking: takım sezonu bıraktı; other: açıklama zorunlu
VETO_REASONS = ("side_a", "side_b", "balance", "injury", "tanking", "other")


class VoteError(ValueError):
    """İstek kurala aykırı. status: HTTP kodu."""

    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def _now():
    return datetime.now(timezone.utc)


def _aware(dt):
    return dt if dt is None or dt.tzinfo else dt.replace(tzinfo=timezone.utc)  # SQLite saat dilimini saklamaz


def _engine():
    engine = db.get_engine()
    if engine is None:
        raise VoteError(503, "Oylama için veritabanı gerekli (DATABASE_URL).")
    return engine


def enabled_for(league_id):
    return str(league_id) in vote_league_ids()


def _require_league(league_id):
    if not enabled_for(league_id):
        raise VoteError(404, "Bu ligde takas oylaması kapalı.")


def hash_token(token):
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


DEVICE_RE = re.compile(r"^[A-Za-z0-9_-]{16,100}$")


def hash_device(device_id):
    if not device_id or not DEVICE_RE.match(device_id):
        raise VoteError(400, "Cihaz kimliği eksik. Sayfayı yenile; sorun sürerse tarayıcının site verilerine izin ver.")
    return hashlib.sha256(f"cihaz:{device_id}".encode("utf-8")).hexdigest()


def hash_ip(ip):
    """Adresin anahtarlı özeti: aynı ağ karşılaştırılır ama adres geri çıkarılamaz (IPv4 düz SHA-256 ile denenerek bulunurdu)."""
    if not ip:
        return None
    key = (admin_key() or "fantazi-oylama").encode("utf-8")
    return hmac.new(key, ip.encode("utf-8"), hashlib.sha256).hexdigest()


# ---------- Ligin takımları ----------
def team_key(info, name):
    """Yahoo takım numarası: sayfa okumasında team_id (3), API'de team_key (466.l.37808.t.3). İkisi de "3" olur."""
    tid = info.get("team_id")
    if tid not in (None, ""):
        return str(tid)
    m = re.search(r"\.t\.(\d+)$", str(info.get("team_key") or ""))
    return m.group(1) if m else name


def league_teams(league_id):
    """[{team_key, team_name, manager, players}] (kadro sırasıyla)."""
    rosters, _ = load_rosters(league_id)
    return [{"team_key": team_key(info, name), "team_name": name, "manager": info.get("manager"),
             "players": list(info.get("players", []))} for name, info in rosters.items()]


# ---------- Kişisel linkler (yönetici) ----------
def managers(league_id):
    """Ligdeki takımlar ve link durumları (anahtarlar gösterilmez; sadece oluşturulduğunda bir kez döner)."""
    _require_league(league_id)
    teams = league_teams(league_id)
    with Session(_engine()) as s:
        rows = {m.team_key: m for m in s.scalars(select(LeagueManager).where(LeagueManager.league_id == league_id))}
    out = []
    for t in teams:
        m = rows.get(t["team_key"])
        out.append({"team_key": t["team_key"], "team_name": t["team_name"],
                    "display_name": (m.display_name if m else None) or t["manager"] or None,
                    "has_link": m is not None, "link_created_at": _aware(m.updated_at) if m else None,
                    "has_device": bool(m and m.device_hash), "device_bound_at": _aware(m.device_bound_at) if m else None})
    return out


def save_manager(league_id, key, display_name=None, rotate=False, reset_device=False):
    """Yöneticinin görünen adını kaydeder; rotate ya da ilk kez ise yeni anahtar üretir ve (bir kez) döndürür.
    Yeni anahtar ve reset_device cihaz bağını kaldırır: link açıldığı ilk cihaza yeniden bağlanır."""
    _require_league(league_id)
    team = next((t for t in league_teams(league_id) if t["team_key"] == key), None)
    if team is None:
        raise VoteError(404, "Takım bu ligde yok.")
    name = (display_name or "").strip()[:100] or None
    token = None
    with Session(_engine()) as s:
        m = s.scalar(select(LeagueManager).where(LeagueManager.league_id == league_id, LeagueManager.team_key == key))
        if m is None or rotate:
            token = secrets.token_urlsafe(VOTE_TOKEN_BYTES)
        if m is None:
            m = LeagueManager(league_id=league_id, team_key=key, team_name=team["team_name"],
                              display_name=name or team["manager"], token_hash=hash_token(token))
            s.add(m)
        else:
            m.team_name = team["team_name"]
            if display_name is not None:
                m.display_name = name
            if token:
                m.token_hash = hash_token(token)
                m.updated_at = _now()
            if token or reset_device:
                m.device_hash, m.device_bound_at = None, None
        s.commit()
        return {"team_key": key, "team_name": m.team_name, "display_name": m.display_name, "token": token}


def identify(token, device_id):
    """Anahtarın sahibi {league_id, team_key, team_name, display_name, device_hash}.
    401: link geçersiz; 403: link başka cihaza bağlı ya da bu cihaz başka takıma bağlı. İlk kullanımda cihaza bağlar."""
    if not token or len(token) > 100:
        raise VoteError(401, "Kişisel link gerekli.")
    device = hash_device(device_id)
    with Session(_engine()) as s:
        m = s.scalar(select(LeagueManager).where(LeagueManager.token_hash == hash_token(token)))
        if m is None or not enabled_for(m.league_id):
            raise VoteError(401, "Link geçersiz ya da yenilenmiş. Yeni linki lig yöneticisinden iste.")
        if m.device_hash and m.device_hash != device:
            raise VoteError(403, "Bu link başka bir cihaza bağlı. Linki ilk açtığın cihazdan gir; "
                                 "cihaz değiştirdiysen lig yöneticisinden cihazını sıfırlamasını iste.")
        if not m.device_hash:
            other = s.scalar(select(LeagueManager).where(
                LeagueManager.league_id == m.league_id, LeagueManager.device_hash == device, LeagueManager.id != m.id))
            if other is not None:
                raise VoteError(403, f"Bu cihaz ligde başka bir takıma ({other.team_name}) bağlı. "
                                     "Bir cihazdan sadece bir takım oy verebilir.")
            m.device_hash, m.device_bound_at = device, _now()
            try:
                s.commit()
            except IntegrityError:  # aynı anda iki linkle bağlanma denemesi
                s.rollback()
                raise VoteError(403, "Bu cihaz ligde başka bir takıma bağlı. Bir cihazdan sadece bir takım oy verebilir.")
        return {"league_id": m.league_id, "team_key": m.team_key, "team_name": m.team_name,
                "display_name": m.display_name or m.team_name, "device_hash": m.device_hash}


# ---------- Geçme kuralı ----------
def normalize_rule(rule):
    """Kuralı doğrular, min_votes'a göre büyükten küçüğe sıralar. 0 oy kademesi zorunlu (her sayı bir kademeye düşsün)."""
    if not isinstance(rule, list) or not 1 <= len(rule) <= VOTE_RULE_MAX_TIERS:
        raise VoteError(400, f"Kural 1-{VOTE_RULE_MAX_TIERS} kademe olmalı.")
    out = []
    for t in rule:
        try:
            mv, ap = int(t["min_votes"]), int(t["approvals"])
        except (KeyError, TypeError, ValueError):
            raise VoteError(400, "Her kademede min_votes ve approvals sayı olmalı.")
        if not 0 <= mv <= VOTE_RULE_MAX_VALUE or not 1 <= ap <= VOTE_RULE_MAX_VALUE:
            raise VoteError(400, f"Oy sayısı 0-{VOTE_RULE_MAX_VALUE}, onay 1-{VOTE_RULE_MAX_VALUE} olmalı.")
        if mv and ap > mv:
            raise VoteError(400, f"{mv} oyla {ap} onay hiç toplanamaz.")
        out.append({"min_votes": mv, "approvals": ap})
    out.sort(key=lambda t: -t["min_votes"])
    if len({t["min_votes"] for t in out}) != len(out):
        raise VoteError(400, "Aynı oy sayısı iki kademede olamaz.")
    if out[-1]["min_votes"] != 0:
        raise VoteError(400, "En alttaki kademe 0 oydan başlamalı.")
    return out


def required_for(rule, cast):
    """Kullanılan oy sayısına göre gereken onay."""
    return next(t["approvals"] for t in rule if cast >= t["min_votes"])


def _poll_rule(poll):
    return poll.approval_rule or [{"min_votes": 0, "approvals": poll.required_approvals}]  # eski oylamalar: sabit sayı


def _rule(s, league_id):
    row = s.get(VoteSetting, league_id)
    return row.approval_rule if row else normalize_rule(VOTE_DEFAULT_RULE)


def get_rule(league_id):
    """{rule, default, is_default}"""
    _require_league(league_id)
    with Session(_engine()) as s:
        row = s.get(VoteSetting, league_id)
        default = normalize_rule(VOTE_DEFAULT_RULE)
        return {"rule": row.approval_rule if row else default, "default": default, "is_default": row is None}


def save_rule(league_id, rule):
    """Yönetici kuralı kaydeder; rule None → varsayılana dön. Sadece yeni açılan oylamaları etkiler."""
    _require_league(league_id)
    clean = None if rule is None else normalize_rule(rule)
    with Session(_engine()) as s:
        row = s.get(VoteSetting, league_id)
        if clean is None:
            if row:
                s.delete(row)
        elif row:
            row.approval_rule, row.updated_at = clean, _now()
        else:
            s.add(VoteSetting(league_id=league_id, approval_rule=clean))
        s.commit()
    return get_rule(league_id)


# ---------- Oylamalar ----------
def _clean_players(items):
    out = []
    for p in items or []:
        name = str(p.get("name") or "").strip()[:100]
        if not name:
            continue
        pid = p.get("id")
        out.append({"id": int(pid) if isinstance(pid, (int, float)) or str(pid).isdigit() else None, "name": name})
    return out


def create_poll(league_id, team_a, team_b, players_a, players_b, snapshot, duration_hours=None):
    """Yönetici takası oylamaya açar. Seçmenler: ligdeki diğer takımlar. Süre saat olarak (yoksa varsayılan)."""
    _require_league(league_id)
    teams = {t["team_key"]: t for t in league_teams(league_id)}
    if team_a not in teams or team_b not in teams:
        raise VoteError(400, "Takımlar bu ligde değil.")
    if team_a == team_b:
        raise VoteError(400, "Takasın iki tarafı aynı takım olamaz.")
    pa, pb = _clean_players(players_a), _clean_players(players_b)
    if not pa or not pb:
        raise VoteError(400, "İki taraf da en az bir oyuncu vermeli.")
    voters = [{"team_key": k, "team_name": t["team_name"]} for k, t in teams.items() if k not in (team_a, team_b)]
    if not voters:
        raise VoteError(400, "Oy verecek takım yok.")
    now = _now()
    with Session(_engine()) as s:
        rule = _rule(s, league_id)
        n_open = s.scalar(select(func.count()).select_from(TradePoll).where(TradePoll.status == OPEN))
        if n_open >= VOTE_MAX_OPEN_POLLS:
            raise VoteError(429, "Çok fazla açık oylama var.")
        poll = TradePoll(league_id=league_id, team_a=team_a, team_a_name=teams[team_a]["team_name"],
                         team_b=team_b, team_b_name=teams[team_b]["team_name"], players_a=pa, players_b=pb,
                         voters=voters, snapshot=snapshot or {}, required_approvals=required_for(rule, len(voters)),
                         approval_rule=rule,
                         status=OPEN, opens_at=now, closes_at=now + (timedelta(hours=duration_hours) if duration_hours else timedelta(seconds=VOTE_DURATION_SECONDS)))
        s.add(poll)
        s.commit()
        return poll.id


def _votes(s, poll_id):
    return list(s.scalars(select(PollVote).where(PollVote.poll_id == poll_id)))


def _settle(s, poll, votes, now=None):
    """Bitme koşulu sağlandıysa sonucu yazar (commit çağıranda)."""
    if poll.status != OPEN:
        return False
    now = now or _now()
    voter_keys = {v["team_key"] for v in poll.voters}
    cast = {v.team_key for v in votes} & voter_keys
    if cast != voter_keys and now < _aware(poll.closes_at):
        return False
    approvals = sum(1 for v in votes if v.vote == "approve" and v.team_key in voter_keys)
    poll.required_approvals = required_for(_poll_rule(poll), len(cast))  # kullanılan oy sayısına göre
    poll.status = PASSED if approvals >= poll.required_approvals else REJECTED
    poll.closed_at = now
    return True


def _names(s, league_id):
    """Takım → yöneticinin görünen adı (sonuçta kimin ne oy verdiği gösterilirken)."""
    return {m.team_key: m.display_name for m in s.scalars(select(LeagueManager).where(LeagueManager.league_id == league_id))}


def _poll_out(poll, votes, me=None, detail=False, names=None, admin=False):
    """Oylama yanıtı. Açıkken oylar ve sayılar gizli; sadece kullanılan oy sayısı ve kişinin kendi oyu.
    admin: yöneticiye kimin oy kullandığı (turnout) da gider, ne oy verdiği gitmez."""
    voter_keys = [v["team_key"] for v in poll.voters]
    by_team = {v.team_key: v for v in votes if v.team_key in voter_keys}
    mine = by_team.get(me["team_key"]) if me else None
    closed = poll.status != OPEN
    out = {
        "id": poll.id, "league_id": poll.league_id, "status": poll.status,
        "team_a": {"team_key": poll.team_a, "team_name": poll.team_a_name, "gives": poll.players_a},
        "team_b": {"team_key": poll.team_b, "team_name": poll.team_b_name, "gives": poll.players_b},
        # Açıkken: şu ana kadar kullanılan oy sayısıyla gereken onay (oy sayısı zaten görünür); bitince kesin değer
        "required_approvals": poll.required_approvals if closed else required_for(_poll_rule(poll), len(by_team)),
        "approval_rule": _poll_rule(poll),
        "opens_at": _aware(poll.opens_at), "closes_at": _aware(poll.closes_at), "closed_at": _aware(poll.closed_at),
        "voter_count": len(voter_keys), "votes_cast": len(by_team),
        "my_vote": ({"vote": mine.vote, "veto_reason": mine.veto_reason, "reason": mine.reason} if mine else None),
        "can_vote": bool(me) and not closed and me["team_key"] in voter_keys and mine is None,
        "is_party": bool(me) and me["team_key"] in (poll.team_a, poll.team_b),
        "approvals": None, "vetoes": None, "votes": None,
    }
    if closed and poll.status != CANCELLED:
        out["approvals"] = sum(1 for v in by_team.values() if v.vote == "approve")
        out["vetoes"] = sum(1 for v in by_team.values() if v.vote == "veto")
        if detail:
            names = names or {}
            nets = {}
            for v in by_team.values():
                if v.ip_hash:
                    nets[v.ip_hash] = nets.get(v.ip_hash, 0) + 1
            out["votes"] = [{"team_key": v["team_key"], "team_name": v["team_name"], "display_name": names.get(v["team_key"]),
                             "same_network": bool(v["team_key"] in by_team and nets.get(by_team[v["team_key"]].ip_hash, 0) > 1),
                             "vote": by_team[v["team_key"]].vote if v["team_key"] in by_team else None,
                             "veto_reason": by_team[v["team_key"]].veto_reason if v["team_key"] in by_team else None,
                             "reason": by_team[v["team_key"]].reason if v["team_key"] in by_team else None}
                            for v in poll.voters]
    if admin:
        names = names or {}
        out["turnout"] = [{"team_key": v["team_key"], "team_name": v["team_name"], "display_name": names.get(v["team_key"]),
                           "voted": v["team_key"] in by_team,
                           "voted_at": _aware(by_team[v["team_key"]].created_at) if v["team_key"] in by_team else None}
                          for v in poll.voters]
    if detail:
        out["snapshot"] = poll.snapshot
    return out


def _load(s, poll_id, league_id=None):
    poll = s.get(TradePoll, poll_id)
    if poll is None or (league_id and poll.league_id != league_id) or not enabled_for(poll.league_id):
        raise VoteError(404, "Oylama bulunamadı.")
    votes = _votes(s, poll.id)
    if _settle(s, poll, votes):
        s.commit()
    return poll, votes


def list_polls(league_id, me=None, limit=50, admin=False):
    """Ligin oylamaları, yeniden eskiye (özet; anlık görüntü yok). admin: kimin oy kullandığı dahil."""
    _require_league(league_id)
    with Session(_engine()) as s:
        polls = list(s.scalars(select(TradePoll).where(TradePoll.league_id == league_id)
                               .order_by(TradePoll.id.desc()).limit(limit)))
        out, changed = [], False
        names = _names(s, league_id) if admin else None
        for p in polls:
            votes = _votes(s, p.id)
            changed |= _settle(s, p, votes)
            out.append(_poll_out(p, votes, me, names=names, admin=admin))
        if changed:
            s.commit()
        return out


def get_poll(poll_id, me=None, league_id=None, admin=False):
    with Session(_engine()) as s:
        poll, votes = _load(s, poll_id, league_id)
        if me and me["league_id"] != poll.league_id:
            raise VoteError(404, "Oylama bulunamadı.")
        return _poll_out(poll, votes, me, detail=True, names=_names(s, poll.league_id), admin=admin)


def cast_vote(poll_id, me, vote, reason=None, ip=None, veto_reason=None):
    """Tek seferlik oy. 400: vetoda sebep yok; 409: zaten oy verdi ya da oylama bitti; 403: seçmen değil."""
    if vote not in VOTES:
        raise VoteError(400, "Oy 'approve' ya da 'veto' olmalı.")
    reason = (reason or "").strip()[:VOTE_REASON_MAX] or None
    if vote == "approve":
        veto_reason = None
    elif veto_reason not in VETO_REASONS:
        raise VoteError(400, "Veto için bir sebep seç. Sebepleri görmüyorsan sayfayı yenile.")
    elif veto_reason == "other" and not reason:
        raise VoteError(400, "Diğer sebebi seçtiysen kısaca açıkla.")
    with Session(_engine()) as s:
        poll, votes = _load(s, poll_id)
        if me["league_id"] != poll.league_id:
            raise VoteError(404, "Oylama bulunamadı.")
        if poll.status != OPEN:
            raise VoteError(409, "Oylama bitti.")
        if me["team_key"] in (poll.team_a, poll.team_b):
            raise VoteError(403, "Takasın tarafları oy veremez.")
        if me["team_key"] not in {v["team_key"] for v in poll.voters}:
            raise VoteError(403, "Bu oylamada oy hakkın yok.")
        if any(v.team_key == me["team_key"] for v in votes):
            raise VoteError(409, "Bu oylamada zaten oy verdin.")
        s.add(PollVote(poll_id=poll.id, team_key=me["team_key"], vote=vote, veto_reason=veto_reason, reason=reason, created_at=_now(),
                       device_hash=me.get("device_hash"), ip_hash=hash_ip(ip)))
        try:
            s.flush()
        except IntegrityError:  # aynı anda iki istek
            s.rollback()
            raise VoteError(409, "Bu oylamada zaten oy verdin.")
        votes = _votes(s, poll.id)
        _settle(s, poll, votes)
        s.commit()
        return _poll_out(poll, votes, me, detail=True, names=_names(s, poll.league_id))


def check_poll(poll_id, league_id):
    """Yönetici isteğiyle anlık sonuç: oylama şimdi bitse geçer mi? Onay/veto sayısı ve kimin ne oy verdiği verilmez.
    Oylamanın kendi (açılışta sabitlenen) kuralıyla; ligin şu anki kuralı farklıysa ona göre sonuç da döner."""
    with Session(_engine()) as s:
        poll, votes = _load(s, poll_id, league_id)
        if poll.status != OPEN:
            raise VoteError(409, "Oylama bitti; sonuç listede.")
        voter_keys = {v["team_key"] for v in poll.voters}
        counted = [v for v in votes if v.team_key in voter_keys]
        cast, approvals = len(counted), sum(1 for v in counted if v.vote == "approve")
        rule, league_rule = _poll_rule(poll), _rule(s, poll.league_id)
        required = required_for(rule, cast)
        out = {"poll_id": poll.id, "passes": approvals >= required, "votes_cast": cast, "voter_count": len(voter_keys),
               "required_approvals": required, "checked_at": _now(),
               "league_rule_differs": league_rule != rule, "passes_league_rule": None}
        if out["league_rule_differs"]:
            out["passes_league_rule"] = approvals >= required_for(league_rule, cast)
        return out


def cancel_poll(poll_id, league_id):
    """Yönetici açık oylamayı iptal eder (ör. takas Yahoo'da geri çekildi)."""
    with Session(_engine()) as s:
        poll, votes = _load(s, poll_id, league_id)
        if poll.status != OPEN:
            raise VoteError(409, "Oylama zaten bitti.")
        poll.status, poll.closed_at = CANCELLED, _now()
        s.commit()
        return _poll_out(poll, votes)
