"""Керування ключами з консолі сервера:
python manage.py create-key <ім'я> | list-keys | revoke-key <ім'я> | logs [N]
"""
import sqlite3
import sys

from app import db, security


def main(argv: list[str]) -> None:
    db.init()
    match argv:
        case ["create-key", name]:
            try:
                print("Ключ (зберігайте, повторно не показується):", security.create_key(name))
            except sqlite3.IntegrityError:
                sys.exit("Ключ з таким ім'ям вже є")
        case ["list-keys"]:
            with db.connect() as conn:
                for r in conn.execute("SELECT name, active, created_at FROM api_keys"):
                    print(r["name"], "активний" if r["active"] else "відкликаний", r["created_at"])
        case ["revoke-key", name]:
            with db.connect() as conn:
                n = conn.execute("UPDATE api_keys SET active = 0 WHERE name = ?", (name,)).rowcount
            print("Відкликано" if n else "Такого ключа немає")
        case ["logs", *rest]:
            limit = int(rest[0]) if rest else 20
            with db.connect() as conn:
                for r in conn.execute("SELECT * FROM request_log ORDER BY id DESC LIMIT ?", (limit,)):
                    print(r["at"], r["key_name"] or "-", r["ip"], r["method"], r["path"], r["status"])
        case _:
            sys.exit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
