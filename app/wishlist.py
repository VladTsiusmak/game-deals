"""Список бажаних ігор: CRUD, перевірка цін, історія та сповіщення.

Кожен ключ бачить лише свої записи: у кожному SQL-запиті є умова key_id = ?.
"""
import sqlite3

from fastapi import APIRouter, HTTPException, Request, Response

from . import db
from .catalog import fetch_game
from .cheapshark import SourceUnavailable, cheapest_deal
from .schemas import WishlistCreate, WishlistUpdate

router = APIRouter()
BATCH = 25  # стільки ігор CheapShark приймає в одному запиті


def public(row: sqlite3.Row) -> dict:
    item = {k: row[k] for k in row.keys() if k != "key_id"}
    item["target_reached"] = row["last_price"] is not None and row["last_price"] <= row["target_price"]
    return item


def own_item(conn, item_id: int, key_id: int) -> sqlite3.Row:
    row = conn.execute("SELECT * FROM wishlist WHERE id = ? AND key_id = ?",
                       (item_id, key_id)).fetchone()
    if not row:
        # 404, а не 403: чужий ключ не повинен навіть знати, що запис існує
        raise HTTPException(404, "Запис не знайдено")
    return row


def save_price(conn, item_id: int, deal: dict) -> None:
    price, checked = float(deal["price"]), db.now()
    conn.execute("UPDATE wishlist SET last_price = ?, checked_at = ? WHERE id = ?",
                 (price, checked, item_id))
    conn.execute("INSERT INTO price_history (item_id, price, store_id, checked_at) VALUES (?, ?, ?, ?)",
                 (item_id, price, deal["storeID"], checked))


@router.post("/wishlist", status_code=201, summary="Додати гру в список бажаного")
async def create_item(request: Request, body: WishlistCreate):
    game, stale = await fetch_game(request, body.game_id)  # перевіряємо, що гра існує
    key_id = request.state.key_id
    try:
        with db.connect() as conn:
            item_id = conn.execute(
                "INSERT INTO wishlist (key_id, game_id, title, target_price, note, created_at)"
                " VALUES (?, ?, ?, ?, ?, ?)",
                (key_id, body.game_id, game["info"]["title"], body.target_price, body.note, db.now()),
            ).lastrowid
            best = cheapest_deal(game)
            if best and not stale:  # стару ціну в історію не пишемо
                save_price(conn, item_id, best)
            return public(own_item(conn, item_id, key_id))
    except sqlite3.IntegrityError:
        raise HTTPException(409, "Ця гра вже є у списку")


@router.get("/wishlist", summary="Мій список бажаного")
def list_items(request: Request):
    with db.connect() as conn:
        rows = conn.execute("SELECT * FROM wishlist WHERE key_id = ? ORDER BY id",
                            (request.state.key_id,)).fetchall()
    return {"items": [public(r) for r in rows]}


@router.post("/wishlist/check", summary="Оновити ціни для всього списку")
async def check_prices(request: Request):
    with db.connect() as conn:
        rows = conn.execute("SELECT id, game_id FROM wishlist WHERE key_id = ?",
                            (request.state.key_id,)).fetchall()
    games = {}
    for start in range(0, len(rows), BATCH):
        ids = ",".join(r["game_id"] for r in rows[start:start + BATCH])
        data, stale = await request.app.state.cheapshark.get("/games", {"ids": ids}, ttl=300)
        if stale:
            raise SourceUnavailable()
        games.update(data or {})
    updated = 0
    with db.connect() as conn:
        for r in rows:
            best = cheapest_deal(games.get(r["game_id"], {}))
            # поки чекали на CheapShark, запис могли видалити
            exists = conn.execute("SELECT 1 FROM wishlist WHERE id = ?", (r["id"],)).fetchone()
            if best and exists:
                save_price(conn, r["id"], best)
                updated += 1
    return {"total": len(rows), "updated": updated}


@router.get("/wishlist/{item_id}", summary="Один запис зі списку")
def get_item(request: Request, item_id: int):
    with db.connect() as conn:
        return public(own_item(conn, item_id, request.state.key_id))


@router.patch("/wishlist/{item_id}", summary="Змінити цільову ціну або нотатку")
def update_item(request: Request, item_id: int, body: WishlistUpdate):
    changes = body.model_dump(exclude_unset=True, exclude_none=True)
    if not changes:
        raise HTTPException(422, "Вкажіть target_price або note")
    # назви стовпців беруться тільки з моделі WishlistUpdate, значення - через ?
    columns = ", ".join(f"{name} = ?" for name in changes)
    with db.connect() as conn:
        own_item(conn, item_id, request.state.key_id)
        conn.execute(f"UPDATE wishlist SET {columns} WHERE id = ?", (*changes.values(), item_id))
        return public(own_item(conn, item_id, request.state.key_id))


@router.delete("/wishlist/{item_id}", status_code=204, summary="Видалити зі списку")
def delete_item(request: Request, item_id: int):
    with db.connect() as conn:
        own_item(conn, item_id, request.state.key_id)
        conn.execute("DELETE FROM wishlist WHERE id = ?", (item_id,))
    return Response(status_code=204)


@router.get("/wishlist/{item_id}/history", summary="Історія цін запису")
def history(request: Request, item_id: int):
    with db.connect() as conn:
        own_item(conn, item_id, request.state.key_id)
        rows = conn.execute(
            "SELECT price, store_id, checked_at FROM price_history WHERE item_id = ? ORDER BY id",
            (item_id,)).fetchall()
    return {"items": [dict(r) for r in rows]}


@router.get("/alerts", summary="Ігри, що подешевшали до цільової ціни")
def alerts(request: Request):
    with db.connect() as conn:
        rows = conn.execute(
            "SELECT * FROM wishlist WHERE key_id = ? AND last_price <= target_price ORDER BY id",
            (request.state.key_id,)).fetchall()
    return {"items": [public(r) for r in rows]}


@router.get("/stats", summary="Підсумки по моєму списку та запитах")
def stats(request: Request):
    with db.connect() as conn:
        wl = conn.execute(
            "SELECT COUNT(*) AS games, COALESCE(SUM(last_price <= target_price), 0) AS reached,"
            " ROUND(COALESCE(SUM(last_price), 0), 2) AS total_price FROM wishlist WHERE key_id = ?",
            (request.state.key_id,)).fetchone()
        requests_made = conn.execute("SELECT COUNT(*) FROM request_log WHERE key_name = ?",
                                     (request.state.key_name,)).fetchone()[0]
    return {**dict(wl), "requests_made": requests_made}
