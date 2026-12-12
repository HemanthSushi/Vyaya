import uuid
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel

from app.models.enums import TransactionType


class AnalyticsBucket(BaseModel):
    key: str
    label: str
    amount_primary: Decimal
    amount_secondary: Decimal


class CategoryBreakdownItem(BaseModel):
    category_id: uuid.UUID
    name: str
    emoji: str
    entry_count: int
    total_primary: Decimal
    total_secondary: Decimal
    percentage: float


class AnalyticsResponse(BaseModel):
    period: Literal["week", "month", "year"]
    offset: int
    period_label: str
    can_go_next: bool
    active_year: int
    active_month: int
    type: TransactionType
    primary_currency: str
    secondary_currency: str
    total_primary: Decimal
    total_secondary: Decimal
    previous_total_primary: Decimal
    trend_percent: float | None
    average_primary: Decimal
    buckets: list[AnalyticsBucket]
    categories: list[CategoryBreakdownItem]
