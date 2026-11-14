"""Yahoo Fantasy API istemcisi (OAuth2, token otomatik yenilenir).

İlk kurulum:  python -m app.sources.yahoo_client
  -> tarayıcıda Yahoo izni verilir, token yahoo_token.json'a kaydedilir
  -> hesabındaki NBA ligleri ve league_id'leri listelenir
"""
import base64
import json
import sys
import time
import webbrowser
import xml.etree.ElementTree as ET
from urllib.parse import parse_qs, urlencode, urlparse

import requests

from app.config import YAHOO_CONFIG_FILE as CONFIG_FILE, YAHOO_TOKEN_FILE as TOKEN_FILE

AUTH_URL = "https://api.login.yahoo.com/oauth2/request_auth"
TOKEN_URL = "https://api.login.yahoo.com/oauth2/get_token"
API_BASE = "https://fantasysports.yahooapis.com/fantasy/v2"


def txt(el, path, default=None):
    """XML elemanından güvenli metin okuma."""
    if el is None:
        return default
    found = el.find(path)
    return found.text if found is not None and found.text is not None else default


class YahooClient:
    def __init__(self):
        if not CONFIG_FILE.exists():
            raise RuntimeError(
                "yahoo_config.json bulunamadı. yahoo_config.example.json dosyasını kopyalayıp doldurun."
            )
        self.cfg = json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
        self.token = json.loads(TOKEN_FILE.read_text(encoding="utf-8")) if TOKEN_FILE.exists() else None

    # ---------- OAuth ----------
    def _token_request(self, data):
        creds = f"{self.cfg['client_id']}:{self.cfg['client_secret']}".encode()
        r = requests.post(
            TOKEN_URL,
            data=data,
            headers={
                "Authorization": "Basic " + base64.b64encode(creds).decode(),
                "Content-Type": "application/x-www-form-urlencoded",
            },
            timeout=20,
        )
        if r.status_code != 200:
            raise RuntimeError(f"Token alınamadı ({r.status_code}): {r.text}")
        tok = r.json()
        tok["expires_at"] = time.time() + int(tok.get("expires_in", 3600)) - 60
        if "refresh_token" not in tok and self.token:
            tok["refresh_token"] = self.token["refresh_token"]
        self.token = tok
        TOKEN_FILE.write_text(json.dumps(tok, indent=2), encoding="utf-8")

    def authorize(self):
        url = AUTH_URL + "?" + urlencode({
            "client_id": self.cfg["client_id"],
            "redirect_uri": self.cfg["redirect_uri"],
            "response_type": "code",
            "scope": "fspt-r",
        })
        print("\nTarayıcıda Yahoo izin sayfası açılıyor. Açılmazsa bu adresi kopyala:\n" + url)
        webbrowser.open(url)
        print("\nİzin verdikten sonra tarayıcı açılmayan bir sayfaya yönlenecek (normal).")
        pasted = input("Adres çubuğundaki TAM adresi (veya sadece code değerini) yapıştır: ").strip()
        code = parse_qs(urlparse(pasted).query).get("code", [pasted])[0]
        self._token_request({
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": self.cfg["redirect_uri"],
        })
        print("✅ Token kaydedildi (yahoo_token.json).")

    def _refresh(self):
        self._token_request({
            "grant_type": "refresh_token",
            "refresh_token": self.token["refresh_token"],
            "redirect_uri": self.cfg["redirect_uri"],
        })

    # ---------- API ----------
    def get(self, path):
        """API çağrısı yapar, namespace'i temizlenmiş XML kökünü döndürür."""
        if not self.token:
            raise RuntimeError("Yahoo token yok. Önce 'python -m app.sources.yahoo_client' çalıştırın.")
        if time.time() >= self.token.get("expires_at", 0):
            self._refresh()

        for attempt in range(2):
            r = requests.get(
                f"{API_BASE}/{path}",
                headers={"Authorization": f"Bearer {self.token['access_token']}"},
                timeout=30,
            )
            if r.status_code == 401 and attempt == 0:
                self._refresh()
                continue
            break
        if r.status_code != 200:
            raise RuntimeError(f"Yahoo API hatası ({r.status_code}) {path}: {r.text}")

        root = ET.fromstring(r.content)
        for el in root.iter():
            if "}" in el.tag:
                el.tag = el.tag.split("}", 1)[1]
        return root


if __name__ == "__main__":
    client = YahooClient()
    if not client.token or "--login" in sys.argv:
        client.authorize()

    root = client.get("users;use_login=1/games;game_keys=nba/leagues")
    leagues = root.findall(".//league")
    if not leagues:
        print("Bu hesapta bu sezon NBA ligi bulunamadı.")
    else:
        print("\nNBA liglerin (yahoo_config.json içindeki league_id'ye yaz):")
        for lg in leagues:
            print(f"  league_id={txt(lg, 'league_id')}   {txt(lg, 'name')}   ({txt(lg, 'season')})")