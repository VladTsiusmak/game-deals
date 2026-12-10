"""Збирає застосунок: маршрути, автентифікація, ліміт, журнал."""
import logging

from fastapi import FastAPI, Request, Security
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.security import APIKeyHeader

from . import __version__, catalog, config, db, security, service, wishlist
from .cheapshark import CheapShark, SourceUnavailable

PUBLIC_PATHS = {"/version", "/health", "/docs", "/openapi.json"}
log = logging.getLogger("uvicorn.error")

# Потрібно лише для кнопки Authorize у Swagger. Сама перевірка - в middleware.
swagger_key = APIKeyHeader(name="X-API-Key", auto_error=False)


def create_app(cheapshark: CheapShark | None = None) -> FastAPI:
    db.init()
    app = FastAPI(title="Game Deals API", version=__version__, redoc_url=None,
                  swagger_ui_oauth2_redirect_url=None)
    app.state.cheapshark = cheapshark or CheapShark()
    app.state.limiter = security.RateLimiter(config.RATE_LIMIT)

    @app.middleware("http")
    async def auth_limit_log(request: Request, call_next):
        # Middleware виконується до маршрутів і перевірки тіла запиту,
        # тому без ключа завжди буде 401 (навіть для неіснуючого шляху).
        key_name, status = None, 500
        try:
            if request.url.path in PUBLIC_PATHS:
                response = await call_next(request)
            else:
                key = request.headers.get("X-API-Key")
                found = security.find_key(key) if key else None
                if not found:
                    response = JSONResponse({"detail": "Немає або неправильний ключ API"}, 401)
                else:
                    key_name = found["name"]
                    request.state.key_id, request.state.key_name = found["id"], key_name
                    limiter = app.state.limiter
                    allowed, remaining, retry = limiter.hit(found["id"])
                    if allowed:
                        response = await call_next(request)
                    else:
                        response = JSONResponse({"detail": "Забагато запитів"}, 429,
                                                headers={"Retry-After": str(retry)})
                    response.headers["X-RateLimit-Limit"] = str(limiter.limit)
                    response.headers["X-RateLimit-Remaining"] = str(remaining)
            status = response.status_code
            return response
        finally:
            # X-Real-IP ставить Nginx; без нього бачили б лише 127.0.0.1
            ip = request.headers.get("X-Real-IP") or (request.client.host if request.client else None)
            log.info("key=%s ip=%s %s %s -> %s", key_name or "-", ip,
                     request.method, request.url.path, status)
            with db.connect() as conn:
                conn.execute(
                    "INSERT INTO request_log (at, key_name, ip, method, path, status)"
                    " VALUES (?, ?, ?, ?, ?, ?)",
                    (db.now(), key_name, ip, request.method, request.url.path, status))

    # Додається після попереднього, тому виконується першим:
    # браузерний preflight (OPTIONS) не несе ключа і не повинен отримати 401.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=config.ALLOWED_ORIGINS,
        allow_methods=["GET", "POST", "PATCH", "DELETE"],
        allow_headers=["X-API-Key", "Content-Type"],
        expose_headers=["Retry-After"],
    )

    @app.exception_handler(SourceUnavailable)
    async def source_down(request: Request, exc: SourceUnavailable):
        return JSONResponse({"detail": "CheapShark тимчасово недоступний"}, 503,
                            headers={"Retry-After": str(exc.retry_after)})

    app.include_router(service.router)
    app.include_router(catalog.router, tags=["catalog"], dependencies=[Security(swagger_key)])
    app.include_router(wishlist.router, tags=["wishlist"], dependencies=[Security(swagger_key)])
    return app
