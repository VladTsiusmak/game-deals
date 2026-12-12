"""Ендпоінти, що читають дані із CheapShark."""
from fastapi import APIRouter, HTTPException, Path, Query, Request

from .cheapshark import REDIRECT_URL, cheapest_deal

router = APIRouter()

DAY, FIVE_MINUTES = 86400, 300


async def store_names(request: Request) -> tuple[dict, bool]:
    data, stale = await request.app.state.cheapshark.get("/stores", {}, ttl=DAY)
    return {s["storeID"]: s["storeName"] for s in data if s["isActive"]}, stale


async def fetch_game(request: Request, game_id: str) -> tuple[dict, bool]:
    data, stale = await request.app.state.cheapshark.get("/games", {"id": game_id}, ttl=FIVE_MINUTES)
    if not isinstance(data, dict) or not data.get("info"):
        raise HTTPException(404, "Гру не знайдено")
    return data, stale


@router.get("/stores", summary="Список активних магазинів")
async def stores(request: Request):
    names, stale = await store_names(request)
    return {"stale": stale, "items": [{"id": i, "name": n} for i, n in names.items()]}


@router.get("/games/search", summary="Пошук гри за назвою")
async def search(request: Request, title: str = Query(min_length=2, max_length=80),
                 limit: int = Query(10, ge=1, le=30)):
    data, stale = await request.app.state.cheapshark.get(
        "/games", {"title": title, "limit": limit}, ttl=FIVE_MINUTES)
    items = [{"game_id": g["gameID"], "title": g["external"],
              "cheapest": float(g["cheapest"]), "thumb": g["thumb"]} for g in data]
    return {"stale": stale, "items": items}


@router.get("/games/{game_id}", summary="Ціни на одну гру в різних магазинах")
async def game(request: Request, game_id: str = Path(pattern=r"^\d{1,10}$")):
    data, stale = await fetch_game(request, game_id)
    names, _ = await store_names(request)
    offers = [{"store": names.get(d["storeID"], d["storeID"]), "price": float(d["price"]),
               "retail_price": float(d["retailPrice"]), "url": REDIRECT_URL + d["dealID"]}
              for d in data["deals"] if d["storeID"] in names]
    best = cheapest_deal(data)
    return {"stale": stale, "game_id": game_id, "title": data["info"]["title"],
            "thumb": data["info"].get("thumb"),
            "current_cheapest": float(best["price"]) if best else None,
            "cheapest_ever": float(data["cheapestPriceEver"]["price"]),
            "offers": sorted(offers, key=lambda o: o["price"])}


@router.get("/deals", summary="Актуальні знижки з фільтрами")
async def deals(request: Request,
                max_price: float | None = Query(None, ge=0, le=100),
                store_id: str | None = Query(None, pattern=r"^\d{1,3}$"),
                sort: str = Query("DealRating", pattern=r"^(DealRating|Savings|Price|Recent|Reviews)$"),
                page: int = Query(0, ge=0, le=50),
                limit: int = Query(20, ge=1, le=60)):
    params = {"pageNumber": page, "pageSize": limit, "onSale": 1, "sortBy": sort}
    if max_price is not None:
        params["upperPrice"] = max_price
    if store_id is not None:
        params["storeID"] = store_id
    data, stale = await request.app.state.cheapshark.get("/deals", params, ttl=FIVE_MINUTES)
    names, _ = await store_names(request)
    items = [{"game_id": d["gameID"], "title": d["title"],
              "store": names.get(d["storeID"], d["storeID"]),
              "price": float(d["salePrice"]), "normal_price": float(d["normalPrice"]),
              "savings_percent": round(float(d["savings"])), "url": REDIRECT_URL + d["dealID"],
              "thumb": d.get("thumb")}
             for d in data]
    return {"stale": stale, "items": items}
