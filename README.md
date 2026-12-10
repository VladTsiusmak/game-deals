# Game Deals API

Сервіс стежить за цінами на ПК-ігри: пошук, порівняння магазинів, список бажаного
з цільовою ціною, історія цін і сповіщення. Зовнішнє джерело даних -
[CheapShark API](https://apidocs.cheapshark.com/).

Стек: Python, FastAPI, SQLite, Nginx, systemd.

## Карта ендпоінтів

Інтерактивна версія: `https://api.vladyslav-tsiusmak.politechlinux/docs` (OpenAPI: `/openapi.json`).

### Службові (публічні)

| Метод і шлях | Що робить |
|---|---|
| `GET /version` | версія застосунку та git-коміт |
| `GET /health` | чи працює сервіс |
| `GET /docs`, `GET /openapi.json` | карта ендпоінтів |

### Основні (потрібен заголовок `X-API-Key`)

| # | Метод і шлях | Вхід | Що повертає |
|---|---|---|---|
| 1 | `GET /stores` | - | активні магазини |
| 2 | `GET /games/search` | `title`, `limit` | знайдені ігри та мінімальна ціна |
| 3 | `GET /games/{game_id}` | - | пропозиції магазинів, історичний мінімум |
| 4 | `GET /deals` | `max_price`, `store_id`, `page`, `limit` | актуальні знижки |
| 5 | `POST /wishlist` | `game_id`, `target_price`, `note` | створений запис (201) |
| 6 | `GET /wishlist` | - | мій список |
| 7 | `GET /wishlist/{item_id}` | - | один запис |
| 8 | `PATCH /wishlist/{item_id}` | `target_price` і/або `note` | оновлений запис |
| 9 | `DELETE /wishlist/{item_id}` | - | 204 |
| 10 | `GET /wishlist/{item_id}/history` | - | історія цін |
| 11 | `POST /wishlist/check` | - | оновлює ціни всього списку |
| 12 | `GET /alerts` | - | ігри, що досягли цільової ціни |
| 13 | `GET /stats` | - | підсумки по списку та кількість запитів |

Коди помилок: `401` немає/неправильний ключ, `404` не знайдено, `409` вже є у списку,
`422` некоректні дані, `429` перевищено ліміт, `503` CheapShark недоступний.

## Локальний запуск

```sh
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
pytest                                   # тести не потребують інтернету
python manage.py create-key me
CONTACT_EMAIL=you@example.com ALLOWED_ORIGINS=http://127.0.0.1:5500 \
  uvicorn app.main:create_app --factory --port 8000
# в іншому терміналі (у web/config.js вкажіть http://127.0.0.1:8000)
python -m http.server 5500 --bind 127.0.0.1 --directory web
```

## Розгортання (Ubuntu/Debian)

```sh
sudo apt update && sudo apt install -y python3-venv nginx git openssl
sudo useradd --system --create-home --shell /usr/sbin/nologin gamedeals
sudo install -d -o gamedeals -g gamedeals /opt/gamedeals
sudo -u gamedeals git clone <URL_РЕПОЗИТОРІЮ> /opt/gamedeals
cd /opt/gamedeals
sudo -u gamedeals python3 -m venv .venv
sudo -u gamedeals .venv/bin/pip install -r requirements.txt
sudo -u gamedeals cp .env.example .env
sudo -u gamedeals nano .env              # вкажіть свою пошту
sudo -u gamedeals .venv/bin/python manage.py create-key vladyslav
sudo cp deploy/gamedeals.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now gamedeals
sudo sh deploy/make-certs.sh /etc/nginx/certs
sudo cp deploy/nginx.conf /etc/nginx/sites-available/gamedeals
sudo ln -s /etc/nginx/sites-available/gamedeals /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

Відкрийте порти 80 і 443 у фаєрволі сервера та хмарного провайдера.

Оновлення: `sudo -u gamedeals git pull && sudo systemctl restart gamedeals`.

Перевірка:

```sh
curl --cacert ca.crt https://api.vladyslav-tsiusmak.politechlinux/version
curl --cacert ca.crt -i https://api.vladyslav-tsiusmak.politechlinux/stores          # 401
curl --cacert ca.crt -H "X-API-Key: КЛЮЧ" https://api.vladyslav-tsiusmak.politechlinux/stores
```

## Про HTTPS

`.politechlinux` не є публічною доменною зоною, тому Let's Encrypt не видасть для неї
сертифікат. `deploy/make-certs.sh` створює власний центр сертифікації; файл `ca.crt`
треба додати в довірені на комп'ютері, з якого відкривається сайт. Якщо в курсі є
спільний CA, використовуйте сертифікат від нього.
