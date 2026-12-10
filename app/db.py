"""SQLite: ключі, список бажаного, історія цін, журнал запитів."""
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

from . import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS api_keys (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL UNIQUE,
    key_hash   TEXT NOT NULL UNIQUE,   -- сам ключ не зберігається
    active     INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS wishlist (
    id           INTEGER PRIMARY KEY,
    key_id       INTEGER NOT NULL REFERENCES api_keys(id),
    game_id      TEXT NOT NULL,
    title        TEXT NOT NULL,
    target_price REAL NOT NULL,
    note         TEXT NOT NULL DEFAULT '',
    last_price   REAL,
    checked_at   TEXT,
    created_at   TEXT NOT NULL,
    UNIQUE (key_id, game_id)
);
CREATE TABLE IF NOT EXISTS price_history (
    id         INTEGER PRIMARY KEY,
    item_id    INTEGER NOT NULL REFERENCES wishlist(id) ON DELETE CASCADE,
    price      REAL NOT NULL,
    store_id   TEXT NOT NULL,
    checked_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS request_log (
    id       INTEGER PRIMARY KEY,
    at       TEXT NOT NULL,
    key_name TEXT,          -- NULL, якщо ключа не було або він неправильний
    ip       TEXT,
    method   TEXT NOT NULL,
    path     TEXT NOT NULL,
    status   INTEGER NOT NULL
);
"""


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


@contextmanager
def connect():
    """З'єднання на одну операцію: commit при успіху, rollback при помилці."""
    conn = sqlite3.connect(config.DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")  # без цього CASCADE не працює
    try:
        with conn:
            yield conn
    finally:
        conn.close()


def init() -> None:
    Path(config.DB_PATH).parent.mkdir(parents=True, exist_ok=True)
    with connect() as conn:
        conn.executescript(SCHEMA)
