"""Yayına elle gönderme: python -m app.publish [--migrate] [--remove LIG_ID]

--migrate: önce yayın veritabanının (PUBLISH_DATABASE_URL) şemasını kurar/günceller.
--remove LIG_ID: ligi yayından kaldırır (PUBLISH_LEAGUE_ID'den de çıkarmazsan sonraki gönderimde geri gelir).
Panel açıkken gönderim 15 dakikada bir otomatik yapılır.
"""
import sys

from app.config import PUBLISH_SHARED_ID
from app.db.migrate import upgrade
from app.services import publish


def main(args):
    if not publish.enabled():
        print(".env içinde PUBLISH_DATABASE_URL ve PUBLISH_LEAGUE_ID gerekli (bkz. YAYIN.md).")
        return 1
    if "--migrate" in args and upgrade(publish.target_url()) != 0:
        return 1
    if "--remove" in args:
        i = args.index("--remove")
        league_id = args[i + 1] if i + 1 < len(args) else ""
        if not league_id.isdigit():
            print("Kullanım: python -m app.publish --remove LIG_ID")
            return 1
        print(f"🗑️  Lig {league_id}: {publish.remove_league(league_id)} kayıt silindi")
        return 0
    res = publish.publish(include_history=True)
    for league_id, sent in res["sent"].items():
        label = "Ortak veri" if league_id == PUBLISH_SHARED_ID else f"Lig {league_id}"
        print(f"✅ {label}: {len(sent)} kayıt gönderildi {sent}")
        for part, err in res["errors"].get(league_id, {}).items():
            print(f"   ⚠️  {part}: {err}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
