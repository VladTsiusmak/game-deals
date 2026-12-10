"""Ключі API та обмеження частоти запитів."""
import hashlib
import secrets
import time
from collections import defaultdict, deque

from . import db


def hash_key(key: str) -> str:
    # Ключ - це 32 випадкові байти, його неможливо підібрати перебором,
    # тому швидкого SHA-256 достатньо (для паролів людей потрібен був би bcrypt).
    return hashlib.sha256(key.encode()).hexdigest()


def create_key(name: str) -> str:
    key = secrets.token_urlsafe(32)
    with db.connect() as conn:
        conn.execute(
            "INSERT INTO api_keys (name, key_hash, created_at) VALUES (?, ?, ?)",
            (name, hash_key(key), db.now()),
        )
    return key  # показується один раз


def find_key(key: str):
    with db.connect() as conn:
        return conn.execute(
            "SELECT id, name FROM api_keys WHERE key_hash = ? AND active = 1",
            (hash_key(key),),
        ).fetchone()


class RateLimiter:
    """Ковзне вікно: не більше `limit` запитів за останні `window` секунд.

    Лічильники живуть у пам'яті процесу, тому uvicorn запускається з одним
    воркером. Для кількох воркерів потрібне спільне сховище (наприклад, Redis).
    """

    def __init__(self, limit: int, window: float = 60.0):
        self.limit = limit
        self.window = window
        self.hits: dict[int, deque] = defaultdict(deque)

    def hit(self, key_id: int) -> tuple[bool, int, int]:
        """Повертає (дозволено, скільки лишилось, через скільки секунд повторити)."""
        t = time.monotonic()
        q = self.hits[key_id]
        while q and q[0] <= t - self.window:
            q.popleft()
        if len(q) >= self.limit:
            return False, 0, int(q[0] + self.window - t) + 1
        q.append(t)
        return True, self.limit - len(q), 0
