"""Yayına elle gönderme: python -m app.publish [--migrate]

--migrate: önce yayın veritabanının (PUBLISH_DATABASE_URL) şemasını kurar/günceller.
Panel açıkken bu iş 15 dakikada bir otomatik yapılır.
"""
import sys

from app.db.migrate import upgrade
from app.services import publish


def main(args):
    if not publish.enabled():
        print(".env içinde PUBLISH_DATABASE_URL ve PUBLISH_LEAGUE_ID gerekli (bkz. YAYIN.md).")
        return 1
    if "--migrate" in args and upgrade(publish.target_url()) != 0:
        return 1
    res = publish.publish(include_history=True)
    print(f"✅ Lig {res['league_id']}: {len(res['sent'])} kayıt gönderildi {res['sent']}")
    for part, err in res["errors"].items():
        print(f"⚠️  {part}: {err}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
