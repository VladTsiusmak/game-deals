"""Службові ендпоінти (публічні): розповідають про сам сервіс."""
import os
import subprocess
import time

from fastapi import APIRouter

from . import __version__, config

router = APIRouter(tags=["service"])
STARTED = time.time()  # момент запуску сервісу


def git_commit() -> str:
    """Хеш поточного коміту. Визначається один раз під час запуску."""
    try:
        return subprocess.run(
            ["git", "rev-parse", "--short", "HEAD"],
            cwd=config.BASE_DIR, capture_output=True, text=True, check=True,
        ).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        return os.getenv("GIT_COMMIT", "unknown")  # якщо .git на сервері немає


GIT_COMMIT = git_commit()


@router.get("/version", summary="Версія застосунку та git-коміт")
def version():
    return {"version": __version__, "git_commit": GIT_COMMIT}


@router.get("/health", summary="Чи працює сервіс")
def health():
    return {"status": "ok", "uptime_seconds": int(time.time() - STARTED)}