from datetime import date, datetime
from decimal import Decimal
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import pytest

from app.core.timezone import resolve_timezone
from app.services.analytics_service import _period_windows
from app.services.currency_service import quantize_amount
from app.services.transaction_service import _format_day_label, _infer_target_currency


def test_resolve_timezone_valid_and_invalid() -> None:
    assert resolve_timezone("Asia/Kolkata") == ZoneInfo("Asia/Kolkata")
    assert resolve_timezone(None) == ZoneInfo("UTC")
    with pytest.raises(Exception):
        resolve_timezone("Invalid/Timezone_Name")


def test_quantize_amount_rounding() -> None:
    assert quantize_amount(Decimal("12.345"), 2) == Decimal("12.35")
    assert quantize_amount(Decimal("84.12345"), 4) == Decimal("84.1235")


def test_infer_target_currency_with_swap() -> None:
    user = SimpleNamespace(primary_currency="INR", secondary_currency="USD")
    assert _infer_target_currency("INR", None, user) == "USD"  # type: ignore[arg-type]
    assert _infer_target_currency("USD", None, user) == "INR"  # type: ignore[arg-type]
    assert _infer_target_currency("EUR", "GBP", user) == "GBP"  # type: ignore[arg-type]


def test_format_day_label() -> None:
    today = date(2026, 12, 12)
    assert _format_day_label(today, today) == "Today"
    assert _format_day_label(date(2026, 12, 11), today) == "Yesterday"
    assert _format_day_label(date(2026, 12, 9), today) == "Wed, Dec 9"
    assert _format_day_label(date(2025, 12, 9), today) == "Tue, Dec 9, 2025"


def test_analytics_period_windows() -> None:
    zone = ZoneInfo("Asia/Kolkata")
    curr_start, curr_end, prev_start, prev_end, elapsed_week, week_buckets = _period_windows(
        "week", zone
    )
    assert len(week_buckets) == 7
    assert (curr_end - curr_start).days == 7
    assert prev_start < curr_start
    assert prev_end <= curr_start
    assert 1 <= elapsed_week <= 7

    _, _, _, _, elapsed_year, year_buckets = _period_windows("year", zone)
    assert len(year_buckets) == 12
    assert 1 <= elapsed_year <= 12
