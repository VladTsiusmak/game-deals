"""Налаштування беруться зі змінних середовища, щоб не зашивати їх у код."""
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent

DB_PATH = os.getenv("DB_PATH", str(BASE_DIR / "data" / "app.db"))
RATE_LIMIT = int(os.getenv("RATE_LIMIT", "60"))
CONTACT_EMAIL = os.getenv("CONTACT_EMAIL", "student@example.com")
ALLOWED_ORIGINS = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "").split(",") if o.strip()]
