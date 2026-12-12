from datetime import date
from decimal import Decimal

from pydantic import BaseModel


class CurrencyItem(BaseModel):
    code: str
    name: str


class CurrenciesResponse(BaseModel):
    currencies: list[CurrencyItem]


class ExchangeRateResponse(BaseModel):
    from_currency: str
    to_currency: str
    rate: Decimal
    rate_date: date
    is_fallback: bool = False
