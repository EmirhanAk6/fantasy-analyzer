"""Basit bellek içi önbellek (süreli)."""
import time


class TTLCache:
    def __init__(self, seconds):
        self.seconds = seconds
        self._data = {}  # key -> (zaman, değer)

    def get(self, key=None):
        hit = self._data.get(key)
        if hit and time.time() - hit[0] < self.seconds:
            return hit[1]
        return None

    def set(self, value, key=None):
        self._data[key] = (time.time(), value)
        return value

    def discard(self, key=None):
        self._data.pop(key, None)

    def clear(self):
        self._data.clear()
