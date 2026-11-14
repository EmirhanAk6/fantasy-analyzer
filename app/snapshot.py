"""Elle kayıt alma: python -m app.snapshot [lig_id ...]

Sunucu açıkken bu iş zaten arka planda 6 saatte bir yapılır.
"""
import json
import sys

from app.services.history import record_snapshot

if __name__ == "__main__":
    result = record_snapshot(sys.argv[1:] or None)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    sys.exit(1 if result["errors"] else 0)
