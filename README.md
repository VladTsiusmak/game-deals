# Game Deals API

Сервіс стежить за цінами на ПК-ігри: пошук, порівняння магазинів, список бажаного
з цільовою ціною, історія цін і сповіщення. Зовнішнє джерело даних -
[CheapShark API](https://apidocs.cheapshark.com/).

Стек: Python, FastAPI, SQLite, Nginx, systemd.

## Карта ендпоінтів

Інтерактивна версія: `https://api.tsiusmak.politechlinux.webuniverseua.com/docs` (OpenAPI: `/openapi.json`).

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
| 4 | `GET /deals` | `max_price`, `store_id`, `sort` (`DealRating`, `Savings`, `Price`, `Recent`, `Reviews`), `page`, `limit` | актуальні знижки |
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
# в іншому терміналі:
python -m http.server 5500 --bind 127.0.0.1 --directory web
```

## Розгортання (Ubuntu 24.04, Nginx і certbot вже встановлені)

Додаток працює на порту 8001 (8000 зайнятий лабораторною), Nginx приймає HTTPS на api.tsiusmak.politechlinux.webuniverseua.com.

```sh
sudo apt update && sudo apt install -y python3-venv git
sudo useradd --system --create-home --shell /usr/sbin/nologin gamedeals
sudo install -d -o gamedeals -g gamedeals /opt/gamedeals
sudo -u gamedeals git clone https://github.com/VladTsiusmak/game-deals.git /opt/gamedeals
cd /opt/gamedeals
sudo -u gamedeals python3 -m venv .venv
sudo -u gamedeals .venv/bin/pip install -r requirements.txt
sudo -u gamedeals cp .env.example .env
sudo -u gamedeals nano .env    # додайте рядок CONTACT_EMAIL=ваша@пошта
sudo -u gamedeals .venv/bin/python manage.py create-key vladyslav
sudo cp deploy/gamedeals.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now gamedeals
```

Сертифікат (спершу тимчасовий конфіг тільки з портом 80):

```sh
sudo tee /etc/nginx/sites-available/api.tsiusmak.politechlinux.webuniverseua.com.conf >/dev/null <<'CONF'
server {
    listen 80;
    listen [::]:80;
    server_name api.tsiusmak.politechlinux.webuniverseua.com;
    location /.well-known/acme-challenge/ { root /var/www/html; }
}
CONF
sudo ln -s /etc/nginx/sites-available/api.tsiusmak.politechlinux.webuniverseua.com.conf /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot certonly --webroot -w /var/www/html -d api.tsiusmak.politechlinux.webuniverseua.com --agree-tos --register-unsafely-without-email
sudo cp deploy/nginx.conf /etc/nginx/sites-available/api.tsiusmak.politechlinux.webuniverseua.com.conf
sudo nginx -t && sudo systemctl reload nginx
```

Оновлення: `sudo -u gamedeals git pull && sudo systemctl restart gamedeals`.

Перевірка:

```sh
curl https://api.tsiusmak.politechlinux.webuniverseua.com/version
curl -i https://api.tsiusmak.politechlinux.webuniverseua.com/stores                          # 401
curl -H "X-API-Key: КЛЮЧ" https://api.tsiusmak.politechlinux.webuniverseua.com/stores
```

Сайт: `https://api.tsiusmak.politechlinux.webuniverseua.com/app/`.

## Про HTTPS

Сертифікат видає Let's Encrypt через certbot (метод webroot), Nginx завершує TLS і
передає запит застосунку на `127.0.0.1:8001`. Запити на порт 80 перенаправляються на HTTPS.
Автоматичне оновлення сертифіката вже налаштоване certbot на сервері.
