"""Oyuncu ismi eşleştirme (Yahoo <-> NBA)."""
import re
import unicodedata


def norm(name):
    """'Darius Acuff Jr.' -> 'darius acuff', 'Y. Konan Niederhäuser' -> 'y konan niederhauser'"""
    s = unicodedata.normalize("NFKD", str(name)).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[.'\-]", " ", s)
    tokens = [t for t in s.split() if t not in {"jr", "sr", "ii", "iii", "iv"}]
    return " ".join(tokens)


def short_key(n):
    """'yanic konan niederhauser' -> 'y konan niederhauser' (Yahoo kısaltmaları için)"""
    tokens = n.split()
    return f"{tokens[0][0]} {' '.join(tokens[1:])}" if len(tokens) > 1 else n
