"""Клієнт зовнішнього API CheapShark: кеш, тайм-аут і поведінка при збоях."""
import time

import httpx

from . import config

BASE_URL = "https://www.cheapshark.com/api/1.0"
REDIRECT_URL = "https://www.cheapshark.com/redirect?dealID="
MAX_CACHE = 500


class SourceUnavailable(Exception):
    def __init__(self, retry_after: int = 60):
        self.retry_after = retry_after


class CheapShark:
    def __init__(self, transport: httpx.AsyncBaseTransport | None = None):
        self.client = httpx.AsyncClient(
            base_url=BASE_URL,
            timeout=10,
            headers={"User-Agent": f"GameDealsCoursework/1.0 ({config.CONTACT_EMAIL})"},
            transport=transport,  # у тестах тут підставна "фальшива" мережа
        )
        self.cache: dict = {}      # ключ запиту -> (коли отримано, дані)
        self.blocked_until = 0.0   # якщо CheapShark відповів 429

    async def get(self, path: str, params: dict, ttl: int) -> tuple[object, bool]:
        """Повертає (дані, stale). stale=True означає застарілу копію з кешу."""
        cache_key = (path, tuple(sorted(params.items())))
        cached = self.cache.get(cache_key)
        t = time.monotonic()
        if cached and t - cached[0] < ttl:
            return cached[1], False

        retry_after = 60
        if t >= self.blocked_until:
            try:
                response = await self.client.get(path, params=params)
                if response.status_code == 429:
                    header = response.headers.get("Retry-After", "")
                    retry_after = int(header) if header.isdigit() else 60
                    self.blocked_until = t + retry_after
                else:
                    response.raise_for_status()
                    data = response.json()
                    if len(self.cache) >= MAX_CACHE:
                        self.cache.pop(next(iter(self.cache)))  # найстаріший запис
                    self.cache[cache_key] = (t, data)
                    return data, False
            except (httpx.HTTPError, ValueError):  # мережа, тайм-аут, 5xx, не JSON
                pass
        else:
            retry_after = int(self.blocked_until - t) + 1

        if cached:
            return cached[1], True
        raise SourceUnavailable(retry_after)


def cheapest_deal(game: dict) -> dict | None:
    """Найдешевша пропозиція з відповіді /games."""
    deals = game.get("deals") or []
    return min(deals, key=lambda d: float(d["price"])) if deals else None
