import os
import tempfile

import httpx
import pytest
from fastapi.testclient import TestClient

from app import config, security
from app.cheapshark import CheapShark
from app.main import create_app

SITE = "https://site.test"


def game(price="4.99"):
    return {"info": {"title": "Test Game", "steamAppID": None, "thumb": "t.jpg"},
            "cheapestPriceEver": {"price": "2.00", "date": 1},
            "deals": [{"storeID": "1", "dealID": "abc%3D", "price": price,
                       "retailPrice": "20.00", "savings": "75.0"}]}


class Fake:
    """Підставний CheapShark: відповідає так, як описано в документації."""
    down = False
    price = "4.99"
    calls = None  # шлях -> параметри останнього запиту до CheapShark

    def __call__(self, request):
        if self.down:
            raise httpx.ConnectError("down")
        path, q = request.url.path.removeprefix("/api/1.0"), request.url.params
        self.calls = {**(self.calls or {}), path: q}
        if path == "/stores":
            return httpx.Response(200, json=[{"storeID": "1", "storeName": "Steam", "isActive": 1}])
        if path == "/deals":
            return httpx.Response(200, json=[{"gameID": "612", "title": "Test Game", "storeID": "1",
                                              "salePrice": "4.99", "normalPrice": "20.00",
                                              "savings": "75.05", "dealID": "abc%3D"}])
        if "title" in q:
            return httpx.Response(200, json=[{"gameID": "612", "external": "Test Game",
                                              "cheapest": "4.99", "thumb": "t.jpg"}])
        if "ids" in q:
            return httpx.Response(200, json={i: game(self.price) for i in q["ids"].split(",")})
        return httpx.Response(200, json=game(self.price) if q["id"] == "612" else [])


@pytest.fixture
def env(monkeypatch):
    with tempfile.TemporaryDirectory() as tmp:
        monkeypatch.setattr(config, "DB_PATH", os.path.join(tmp, "t.db"))
        monkeypatch.setattr(config, "ALLOWED_ORIGINS", [SITE])
        fake = Fake()
        app = create_app(CheapShark(httpx.MockTransport(fake)))
        key = security.create_key("test")
        yield TestClient(app, headers={"X-API-Key": key}), app, fake


@pytest.mark.parametrize("path", ["/stores", "/wishlist", "/stats", "/no-such-path"])
def test_401(env, path):
    _, app, _ = env
    anon = TestClient(app)
    assert anon.get(path).status_code == 401
    assert anon.get(path, headers={"X-API-Key": "wrong"}).status_code == 401


def test_401_even_with_broken_body(env):
    _, app, _ = env
    assert TestClient(app).post("/wishlist", content="{bad").status_code == 401


def test_service_endpoints_are_public(env):
    _, app, _ = env
    anon = TestClient(app)
    for path in ["/version", "/health", "/docs", "/openapi.json"]:
        assert anon.get(path).status_code == 200
    assert anon.get("/version").json()["git_commit"]


def test_catalog(env):
    client, _, _ = env
    assert client.get("/stores").json()["items"] == [{"id": "1", "name": "Steam"}]
    assert client.get("/games/search?title=test").json()["items"][0]["game_id"] == "612"
    offer = client.get("/games/612").json()["offers"][0]
    assert offer["url"].endswith("dealID=abc%3D")  # не кодується вдруге
    assert client.get("/deals?max_price=5").json()["items"][0]["savings_percent"] == 75
    assert client.get("/games/999").status_code == 404
    assert client.get("/games/612").json()["thumb"] == "t.jpg"


def test_deals_sorting(env):
    client, _, fake = env
    client.get("/deals?sort=Savings")
    assert fake.calls["/deals"]["sortBy"] == "Savings"
    assert client.get("/deals?sort=DROP").status_code == 422


def test_wishlist_crud(env):
    client, _, fake = env
    r = client.post("/wishlist", json={"game_id": "612", "target_price": 3})
    assert r.status_code == 201 and r.json()["target_reached"] is False
    item = r.json()["id"]
    assert client.post("/wishlist", json={"game_id": "612", "target_price": 3}).status_code == 409
    assert len(client.get("/wishlist").json()["items"]) == 1
    assert client.patch(f"/wishlist/{item}", json={"target_price": 10}).json()["target_reached"]
    assert client.patch(f"/wishlist/{item}", json={}).status_code == 422
    assert client.get("/alerts").json()["items"][0]["id"] == item
    fake.price = "1.00"
    client.app.state.cheapshark.cache.clear()
    assert client.post("/wishlist/check").json() == {"total": 1, "updated": 1}
    assert [h["price"] for h in client.get(f"/wishlist/{item}/history").json()["items"]] == [4.99, 1.0]
    assert client.get("/stats").json()["games"] == 1
    assert client.delete(f"/wishlist/{item}").status_code == 204
    assert client.get(f"/wishlist/{item}").status_code == 404


def test_keys_are_isolated_and_revocable(env):
    client, app, _ = env
    item = client.post("/wishlist", json={"game_id": "612", "target_price": 3}).json()["id"]
    other = TestClient(app, headers={"X-API-Key": security.create_key("other")})
    assert other.get("/wishlist").json()["items"] == []
    assert other.delete(f"/wishlist/{item}").status_code == 404


def test_rate_limit_is_per_key(env):
    client, app, _ = env
    app.state.limiter.limit = 3
    assert [client.get("/wishlist").status_code for _ in range(4)] == [200, 200, 200, 429]
    assert "Retry-After" in client.get("/wishlist").headers
    other = TestClient(app, headers={"X-API-Key": security.create_key("other")})
    assert other.get("/wishlist").status_code == 200


def test_source_down(env):
    client, app, fake = env
    assert client.get("/stores").json()["stale"] is False
    fake.down = True
    assert client.get("/games/612").status_code == 503      # у кеші нічого немає
    app.state.cheapshark.cache = {k: (-1e9, v[1]) for k, v in app.state.cheapshark.cache.items()}
    assert client.get("/stores").json()["stale"] is True    # віддаємо стару копію


def test_cors_preflight_needs_no_key(env):
    _, app, _ = env
    r = TestClient(app).options("/wishlist", headers={
        "Origin": SITE, "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "x-api-key"})
    assert r.status_code == 200 and r.headers["access-control-allow-origin"] == SITE
