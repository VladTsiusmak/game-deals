"""Формат тіл запитів. FastAPI сам перевіряє їх і відповідає 422 на помилки."""
from pydantic import BaseModel, Field


class WishlistCreate(BaseModel):
    game_id: str = Field(pattern=r"^\d{1,10}$", examples=["612"])
    target_price: float = Field(gt=0, le=1000, examples=[9.99])
    note: str = Field(default="", max_length=200)


class WishlistUpdate(BaseModel):
    target_price: float | None = Field(default=None, gt=0, le=1000)
    note: str | None = Field(default=None, max_length=200)
