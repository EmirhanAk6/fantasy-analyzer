"""Telegram Bot API (sadece bilgisayardaki yayıncı kullanır; anahtar .env'deki TELEGRAM_BOT_TOKEN)."""
import requests

from app.config import get_env

TIMEOUT = 20


class TelegramError(RuntimeError):
    """code: Telegram'ın hata kodu (403 = kullanıcı botu engellemiş)."""

    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def token():
    return (get_env("TELEGRAM_BOT_TOKEN") or "").strip()


def _call(method, **params):
    try:
        r = requests.post(f"https://api.telegram.org/bot{token()}/{method}", json=params, timeout=TIMEOUT)
        data = r.json()
    except (requests.RequestException, ValueError) as e:
        # Hata metni adresi (içinde bot anahtarı) taşır: konsola yazılmasın
        raise TelegramError(0, f"Telegram'a ulaşılamadı ({type(e).__name__}).") from None
    if not data.get("ok"):
        raise TelegramError(data.get("error_code", 0), str(data.get("description") or "bilinmeyen hata"))
    return data["result"]


def bot_username():
    return _call("getMe")["username"]


def updates(offset):
    return _call("getUpdates", offset=offset, timeout=0, allowed_updates=["message"])


def send(chat_id, text):
    return _call("sendMessage", chat_id=chat_id, text=text, link_preview_options={"is_disabled": True})
